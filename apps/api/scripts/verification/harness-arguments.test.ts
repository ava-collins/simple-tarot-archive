import { describe, expect, it } from 'vitest';
import { parseHarnessArguments } from './harness-arguments';

describe('parseHarnessArguments', () => {
    it('defaults runs to ten', () => {
        expect(parseHarnessArguments([])).toEqual({ ok: true, value: { runs: 10 } });
    });
    it('accepts an explicit run count', () => {
        expect(parseHarnessArguments(['--runs', '25'])).toEqual({
            ok: true,
            value: { runs: 25 }
        });
    });
    it('rejects zero runs', () => {
        expect(parseHarnessArguments(['--runs', '0']).ok).toBe(false);
    });
    it('rejects a negative run count', () => {
        expect(parseHarnessArguments(['--runs', '-3']).ok).toBe(false);
    });
    it('rejects a non-numeric run count', () => {
        expect(parseHarnessArguments(['--runs', 'ten']).ok).toBe(false);
    });
    it('accepts the maximum run count', () => {
        expect(parseHarnessArguments(['--runs', '200'])).toEqual({
            ok: true,
            value: { runs: 200 }
        });
    });
    it('rejects a run count above the maximum', () => {
        expect(parseHarnessArguments(['--runs', '201'])).toEqual({
            ok: false,
            message: '--runs must be at most 200.'
        });
    });
    it('rejects a fractional or partly numeric run count', () => {
        expect(parseHarnessArguments(['--runs', '2.5']).ok).toBe(false);
        expect(parseHarnessArguments(['--runs', '5x']).ok).toBe(false);
    });
    it('rejects a flag with no value', () => {
        expect(parseHarnessArguments(['--runs']).ok).toBe(false);
        expect(parseHarnessArguments(['--base-url']).ok).toBe(false);
    });
    it('accepts a local base url', () => {
        expect(parseHarnessArguments(['--base-url', 'http://localhost:4100'])).toEqual({
            ok: true,
            value: { runs: 10, baseUrl: 'http://localhost:4100' }
        });
    });
    it('accepts every loopback host', () => {
        for (const host of ['localhost', '127.0.0.1', '[::1]']) {
            expect(parseHarnessArguments(['--base-url', `http://${host}:4100`])).toEqual({
                ok: true,
                value: { runs: 10, baseUrl: `http://${host}:4100` }
            });
        }
    });
    it('strips one trailing slash from a base url', () => {
        expect(parseHarnessArguments(['--base-url', 'http://127.0.0.1:4100/'])).toEqual({
            ok: true,
            value: { runs: 10, baseUrl: 'http://127.0.0.1:4100' }
        });
    });
    it('strips every trailing slash, not just one', () => {
        for (const suffix of ['//', '///']) {
            expect(
                parseHarnessArguments(['--base-url', `http://127.0.0.1:4100${suffix}`])
            ).toEqual({
                ok: true,
                value: { runs: 10, baseUrl: 'http://127.0.0.1:4100' }
            });
        }
    });
    it('strips every trailing slash after a path too', () => {
        expect(
            parseHarnessArguments(['--base-url', 'http://127.0.0.1:4100/api//'])
        ).toEqual({
            ok: true,
            value: { runs: 10, baseUrl: 'http://127.0.0.1:4100/api' }
        });
    });
    it('leaves a base url with no trailing slash alone', () => {
        expect(parseHarnessArguments(['--base-url', 'http://127.0.0.1:4100'])).toEqual({
            ok: true,
            value: { runs: 10, baseUrl: 'http://127.0.0.1:4100' }
        });
    });
    it('rejects a base url that is not loopback', () => {
        const result = parseHarnessArguments([
            '--base-url',
            'https://api.simpletarot.example'
        ]);
        expect(result.ok).toBe(false);
        expect(result.ok ? '' : result.message).toContain('this machine');
    });
    it('rejects a non-loopback base url even with a trailing slash', () => {
        expect(
            parseHarnessArguments(['--base-url', 'https://api.simpletarot.example/']).ok
        ).toBe(false);
    });
    it('rejects a base url carrying a query string', () => {
        for (const url of [
            'http://127.0.0.1:4100?x=1',
            'http://127.0.0.1:4100/?x=1',
            'http://127.0.0.1:4100/api?x=1'
        ]) {
            const result = parseHarnessArguments(['--base-url', url]);
            expect(result.ok).toBe(false);
            expect(result.ok ? '' : result.message).toContain('no query string');
        }
    });
    it('rejects a base url carrying a fragment', () => {
        const result = parseHarnessArguments(['--base-url', 'http://127.0.0.1:4100#top']);
        expect(result.ok).toBe(false);
        expect(result.ok ? '' : result.message).toContain('fragment');
    });
    it('rejects a bare query or fragment marker, which URL reports as empty', () => {
        // `new URL(...).search` and `.hash` are both '' for each of these, so a check on
        // those properties accepts them and the value builds `...?/health`.
        for (const url of [
            'http://127.0.0.1:4100?',
            'http://127.0.0.1:4100/?',
            'http://127.0.0.1:4100/api#',
            'http://127.0.0.1:4100#'
        ]) {
            const result = parseHarnessArguments(['--base-url', url]);
            expect(result.ok).toBe(false);
            expect(result.ok ? '' : result.message).toBe(
                '--base-url must be an origin with an optional path, carrying no query string or fragment.'
            );
        }
    });
    it('rejects a base url carrying credentials', () => {
        // `URL.origin` excludes userinfo, so the derived value would drop these without
        // saying so -- and the summary and the verdict file both record `baseUrl`, where the
        // redactor matches ARNs and account ids only.
        const result = parseHarnessArguments([
            '--base-url',
            'http://user:pass@127.0.0.1:4100'
        ]);
        expect(result.ok).toBe(false);
        expect(result.ok ? '' : result.message).toBe(
            '--base-url must carry no credentials: the value is recorded in the verdict file.'
        );
    });
    it('rejects a base url carrying a bare username', () => {
        const result = parseHarnessArguments(['--base-url', 'http://user@127.0.0.1:4100']);
        expect(result.ok).toBe(false);
        expect(result.ok ? '' : result.message).toContain('no credentials');
    });
    it('rejects a base url that is not http', () => {
        expect(parseHarnessArguments(['--base-url', 'ftp://example.test']).ok).toBe(false);
        expect(parseHarnessArguments(['--base-url', 'ftp://localhost']).ok).toBe(false);
    });
    it('rejects a base url that does not parse', () => {
        expect(parseHarnessArguments(['--base-url', 'not a url']).ok).toBe(false);
    });
    it('rejects an unknown flag', () => {
        expect(parseHarnessArguments(['--tolerate', '0.5']).ok).toBe(false);
    });
});
