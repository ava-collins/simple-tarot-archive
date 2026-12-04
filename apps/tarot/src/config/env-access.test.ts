import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Expo inlines EXPO_PUBLIC_* values into the app bundle only for dot-notation reads
// (process.env.EXPO_PUBLIC_X). A computed read such as process.env[key] stays a runtime
// lookup and is undefined in a store build. This test keeps that bug from coming back.
const appRoot = fileURLToPath(new URL('../..', import.meta.url));
const srcRoot = join(appRoot, 'src');

const listSourceFiles = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const path = join(dir, entry.name);

        if (entry.isDirectory()) {
            return listSourceFiles(path);
        }

        return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
    });

describe('Expo public env access', () => {
    it('reads EXPO_PUBLIC values only with dot notation', () => {
        const offenders = listSourceFiles(srcRoot)
            .filter(file => /process\.env\[/.test(readFileSync(file, 'utf8')))
            .map(file => relative(appRoot, file));

        expect(offenders).toEqual([]);
    });
});
