// Release-mode guard: export the iOS JavaScript bundle in production mode and fail if any
// EXPO_PUBLIC_* value a store build needs was not inlined. A Debug simulator build cannot
// show this bug, because Metro serves process.env at runtime there.
//
// Locally:  yarn check:release-env:local (reads .env.local)
// EAS:      the job's EAS environment provides process.env.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { RELEASE_ENV_KEYS, findMissingInlinedValues, findUnsetKeys } from './release-env.mjs';

const appRoot = fileURLToPath(new URL('..', import.meta.url));
const unset = findUnsetKeys(process.env);

if (unset.length > 0) {
    console.error(
        `release env check: not set in this environment: ${unset.join(', ')}. ` +
            'Locally run `yarn check:release-env:local` (reads .env.local); on EAS, check the job environment.'
    );
    process.exit(1);
}

const outputDir = mkdtempSync(join(tmpdir(), 'tarot-release-check-'));

try {
    const exported = spawnSync(
        'npx',
        ['expo', 'export', '--platform', 'ios', '--no-bytecode', '--output-dir', outputDir],
        { cwd: appRoot, env: { ...process.env, NODE_ENV: 'production' }, stdio: 'inherit' }
    );

    if (exported.status !== 0) {
        console.error('release env check: expo export failed');
        process.exit(exported.status ?? 1);
    }

    const bundleDir = join(outputDir, '_expo', 'static', 'js', 'ios');
    const bundleText = readdirSync(bundleDir)
        .map(file => readFileSync(join(bundleDir, file), 'utf8'))
        .join('\n');
    const missing = findMissingInlinedValues(bundleText, process.env);

    if (missing.length > 0) {
        console.error(`release env check FAILED, not inlined: ${missing.join(', ')}`);
        process.exit(1);
    }

    console.log(`release env OK (${RELEASE_ENV_KEYS.length} keys)`);
} finally {
    rmSync(outputDir, { force: true, recursive: true });
}
