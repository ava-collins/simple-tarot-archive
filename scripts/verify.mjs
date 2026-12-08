#!/usr/bin/env node
// `yarn verify`: run both offline quality gates and report both honestly.
//
// Exit statuses (same contract as `verify:live`):
//   0  every gate passed and the coverage guard held
//   1  a gate failed, or the coverage guard tripped
//   2  could not evaluate (workspace list unreadable, manifest unreadable)
//   3  usage error (unused: this script takes no arguments)
//
// Child output is teed, not captured: unlike the live driver, `yarn build`
// and `yarn test` make no AWS calls and print no secrets, so their output
// streams through live while also being buffered for parsing. The children
// get pipes rather than a TTY, so colour and other TTY-dependent formatting
// differ from a manual run.
// Each exit status is read straight off the child process event, never from
// anything downstream of its output, so `| tail` style masking cannot happen.
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const WARNING_BASELINE = 386;

// Must equal the `--exclude` names in the root `test` script; checkCoverage
// compares the two (it does not derive one from the other) so drift trips the guard.
const ROOT_WORKSPACE = 'simpletarot';
const EXCLUDED = [ROOT_WORKSPACE, '@simpletarot/ui'];
const EXPECTED_COVERED = ['api', 'infra', 'tarot', '@simpletarot/cards', '@simpletarot/hooks'];

// Must equal one `&&` stage of the root `build` script. `yarn build` is the project's own
// named gate and this script keeps driving it, so the only thing guarding the lint stage is
// this comparison: dropping `yarn lint &&` otherwise leaves an ESLint warning count of
// `unknown`, which is also what a legitimately clean tree reports. Compared, never derived,
// so a careless edit has to be acknowledged rather than silently adopted.
const BUILD_LINT_STAGE = 'yarn lint';

// The glob that runs the verification harness's own tests. The coverage guard below works at
// workspace granularity, so `api` dropping this glob loses every test of the harness's own
// judging module -- 122 of the api workspace's 482 when this check was added -- while `yarn
// test` still passes and the guard still reports five covered workspaces. Compared against
// the config's text, never derived from it.
const API_VITEST_CONFIG = 'apps/api/vitest.config.mjs';
const HARNESS_TEST_GLOB = 'scripts/**/*.test.ts';

const EXIT_FAILED = 1;
const EXIT_UNEVALUABLE = 2;

const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;
const ESLINT_SUMMARY = /✖ (\d+) problems? \((\d+) errors?, (\d+) warnings?\)/;

const runGate = (name, args) =>
    new Promise((done) => {
        const started = Date.now();
        process.stdout.write(`\n=== ${name}: yarn ${args.join(' ')} ===\n`);
        const child = spawn('yarn', args, { cwd: ROOT, stdio: ['inherit', 'pipe', 'pipe'] });
        const chunks = [];
        child.stdout.on('data', (c) => { chunks.push(c); process.stdout.write(c); });
        child.stderr.on('data', (c) => { chunks.push(c); process.stderr.write(c); });
        const finish = (code, signal, error) =>
            done({
                name,
                code,
                signal,
                error,
                ms: Date.now() - started,
                output: Buffer.concat(chunks).toString('utf8'),
            });
        child.on('error', (error) => finish(null, null, error));
        child.on('close', (code, signal) => finish(code, signal, null));
    });

const gatePassed = (gate) => gate.code === 0;
const describeStatus = (gate) =>
    gate.error ? `spawn error: ${gate.error.message}` : gate.signal ? `signal ${gate.signal}` : String(gate.code);

// Both counts as strings; `unknown` (never `0`) when the ESLint line is absent. The error
// count is reported alongside the warnings because a build printing
// `12 problems (3 errors, 386 warnings)` otherwise renders identically to a clean one --
// reassuring output on the one failure this harness was built for.
const lintCounts = (output) => {
    const match = output.replace(ANSI, '').match(ESLINT_SUMMARY);
    return match ? { errors: match[2], warnings: match[3] } : { errors: 'unknown', warnings: 'unknown' };
};

// The quoted entries of the config's `include` array, or undefined when there is no such
// array to read. Read as text on purpose: importing the config would run it.
const includeGlobs = (source) => {
    const match = source.match(/include\s*:\s*\[([^\]]*)\]/);
    return match ? [...match[1].matchAll(/['"]([^'"]+)['"]/g)].map((entry) => entry[1]) : undefined;
};

const checkCoverage = () => {
    const list = spawnSync('yarn', ['workspaces', 'list', '--json'], { cwd: ROOT, encoding: 'utf8' });
    if (list.status !== 0) {
        return { evaluable: false, reason: `'yarn workspaces list --json' exited ${list.status ?? list.signal ?? list.error}` };
    }
    let workspaces;
    try {
        workspaces = list.stdout.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
        if (workspaces.length === 0 || workspaces.some((w) => typeof w.name !== 'string' || typeof w.location !== 'string')) {
            throw new Error('entries lack name/location');
        }
    } catch (error) {
        return { evaluable: false, reason: `workspace list is not valid NDJSON (${error.message})` };
    }

    const hasTestScript = (workspace) => {
        const manifest = JSON.parse(readFileSync(join(ROOT, workspace.location, 'package.json'), 'utf8'));
        return typeof manifest.scripts?.test === 'string';
    };

    const problems = [];
    let covered;
    let cutShort = null;
    try {
        const rootScripts = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).scripts ?? {};
        const rootScript = rootScripts.test ?? '';
        const buildScript = rootScripts.build ?? '';
        if (!buildScript.split('&&').map((stage) => stage.trim()).includes(BUILD_LINT_STAGE)) {
            problems.push(`the root 'build' script no longer runs '${BUILD_LINT_STAGE}' as one of its stages (it is '${buildScript}'), so 'yarn build' no longer lints and this script's ESLint warning count silently reads 'unknown', exactly as it does on a clean tree; restore the stage, or update BUILD_LINT_STAGE in verify.mjs if the lint gate has deliberately moved`);
        }
        const vitestGlobs = includeGlobs(readFileSync(join(ROOT, API_VITEST_CONFIG), 'utf8'));
        if (vitestGlobs === undefined) {
            problems.push(`${API_VITEST_CONFIG} has no readable 'include' array, so nothing can confirm that the verification harness's own tests still run; restore the array, or update includeGlobs in verify.mjs if the config's shape has deliberately changed`);
        } else if (!vitestGlobs.includes(HARNESS_TEST_GLOB)) {
            problems.push(`${API_VITEST_CONFIG} no longer includes '${HARNESS_TEST_GLOB}' (it includes ${vitestGlobs.join(', ') || 'nothing'}), so the verification harness's own tests stop running while 'yarn test' still passes and this guard still counts 'api' as covered; restore the glob, or update HARNESS_TEST_GLOB in verify.mjs if the harness's tests have deliberately moved`);
        }
        const declared = [...rootScript.matchAll(/--exclude[ =]+(\S+)/g)].map((m) => m[1]);
        const missing = EXCLUDED.filter((n) => !declared.includes(n));
        const extra = declared.filter((n) => !EXCLUDED.includes(n));
        if (missing.length > 0 || extra.length > 0) {
            problems.push(`the root 'test' script's exclusions no longer match EXCLUDED in verify.mjs (only in constant: ${missing.join(', ') || 'none'}; only in script: ${extra.join(', ') || 'none'}); decide which is right and update the other`);
        }
        const names = workspaces.map((w) => w.name);
        covered = workspaces.filter((w) => !EXCLUDED.includes(w.name));
        const coveredNames = covered.map((w) => w.name);

        for (const name of coveredNames.filter((n) => !EXPECTED_COVERED.includes(n))) {
            problems.push(`new workspace '${name}' is not in the expected covered set; add it to EXPECTED_COVERED or to the exclusions in the root 'test' script`);
        }
        for (const name of EXPECTED_COVERED.filter((n) => !coveredNames.includes(n))) {
            problems.push(`expected workspace '${name}' is missing from the workspace list`);
        }
        // `foreach run test` silently skips a workspace with no test script.
        for (const workspace of covered.filter((w) => EXPECTED_COVERED.includes(w.name))) {
            if (!hasTestScript(workspace)) {
                problems.push(`'${workspace.name}' declares no 'test' script, so 'yarn test' silently skips it; restore the script, or remove it from EXPECTED_COVERED if it should no longer be tested`);
            }
        }
        // An excluded workspace that gains tests would never run under `yarn verify`.
        // The root is exempt: its `test` script is the dispatcher that runs every
        // other workspace's tests, so it must always exist and must always be excluded.
        for (const name of EXCLUDED.filter((n) => n !== ROOT_WORKSPACE && names.includes(n))) {
            if (hasTestScript(workspaces.find((w) => w.name === name))) {
                problems.push(`excluded workspace '${name}' now declares a 'test' script; its tests never run under 'yarn test', so the exclusion list needs revisiting`);
            }
        }
    } catch (error) {
        cutShort = `evaluation stopped early by ${error.name}: ${error.message}`;
    }
    if (cutShort && problems.length === 0) return { evaluable: false, reason: cutShort };
    return { evaluable: true, cutShort, problems, covered: (covered ?? []).map((w) => w.name) };
};

const pad = (value, width) => String(value).padEnd(width);

const main = async () => {
    const build = await runGate('build', ['build']);
    const test = await runGate('test', ['test']);
    const coverage = checkCoverage();

    const lint = lintCounts(build.output);
    const rows = [
        ['gate', 'exit', 'duration', 'eslint'],
        ['build', describeStatus(build), `${(build.ms / 1000).toFixed(1)}s`, `${lint.warnings} warnings (baseline ${WARNING_BASELINE}), ${lint.errors} errors`],
        ['test', describeStatus(test), `${(test.ms / 1000).toFixed(1)}s`, '-'],
    ];
    const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
    console.log('\n=== verify summary ===');
    for (const row of rows) console.log(row.map((cell, i) => pad(cell, widths[i])).join('  ').trimEnd());

    if (!coverage.evaluable) {
        console.log(`\ncoverage guard: COULD NOT EVALUATE: ${coverage.reason}`);
    } else if (coverage.problems.length > 0) {
        console.log('\ncoverage guard: TRIPPED');
        for (const problem of coverage.problems) console.log(`  - ${problem}`);
        if (coverage.cutShort) console.log(`  (and ${coverage.cutShort})`);
    } else {
        console.log(`\ncoverage guard: ok, ${coverage.covered.length} covered workspaces: ${coverage.covered.join(', ')}`);
    }

    const failed = !gatePassed(build) || !gatePassed(test) || (coverage.evaluable && coverage.problems.length > 0);
    if (failed) {
        console.log('\nverify: FAILED');
        return EXIT_FAILED;
    }
    if (!coverage.evaluable) {
        console.log('\nverify: could not evaluate coverage');
        return EXIT_UNEVALUABLE;
    }
    console.log('\nverify: passed');
    return 0;
};

// exitCode, not exit(): exit() can truncate output on a piped stdout.
process.exitCode = await main();
