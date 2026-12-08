export type HarnessArguments = { runs: number; baseUrl?: string };
export type HarnessArgumentsResult =
    | { ok: true; value: HarnessArguments }
    | { ok: false; message: string };

const DEFAULT_RUNS = 10;
/** Bounds spend, not a technical limit: each reading costs real Bedrock calls. */
export const MAX_RUNS = 200;
const POSITIVE_INTEGER = /^[1-9]\d*$/;
const ALLOWED_PROTOCOLS = ['http:', 'https:'];

/**
 * `--base-url` targets a server already running on this machine and nothing else. The
 * deployed dev API sits behind a Cognito JWT authorizer, so pointing the harness at it
 * would need token acquisition and token redaction that live in the corpus repository's
 * evaluation harness instead. Enforced here rather than left as a convention.
 */
const LOOPBACK_HOSTNAMES = ['localhost', '127.0.0.1', '[::1]'];

const PROTOCOL_MESSAGE = '--base-url must be an http or https URL.';
const LOOPBACK_MESSAGE = `--base-url must address this machine (${LOOPBACK_HOSTNAMES.join(', ')}); it never targets a deployed API.`;
const ORIGIN_MESSAGE =
    '--base-url must be an origin with an optional path, carrying no query string or fragment.';
/**
 * Says why, because the cost is invisible from where the operator stands: the base URL is
 * printed in the summary and stored in the verdict file under `apps/api/.verification/`, and
 * the redactor matches ARNs and account ids only, so a password would be written to disk
 * verbatim. Dropping it silently would be worse than rejecting it — the request then fails
 * with a 401 that the configuration guard reports as the API requiring authentication,
 * sending the operator to the API's auth settings when the cause was their own flag.
 */
const CREDENTIALS_MESSAGE =
    '--base-url must carry no credentials: the value is recorded in the verdict file.';

type BaseUrlResult = { ok: true; value: string } | { ok: false; message: string };

/** `?` or `#` anywhere, which `URL.search` and `URL.hash` cannot both report. */
const QUERY_OR_FRAGMENT = /[?#]/;
const TRAILING_SLASHES = /\/+$/;

function fail(message: string): HarnessArgumentsResult {
    return { ok: false, message };
}

/**
 * Rebuilt from the parsed URL rather than handed back as it was typed. Returning the
 * operator's own string meant every property the checks below did not happen to ask about
 * survived into use, and each request is built as `${baseUrl}/path` — which admitted one
 * trailing slash, then several, then a query string, then an empty one, each burning the
 * full health budget. Derived from the URL grammar, the accepted set follows from the
 * grammar instead of from whichever inputs anyone thought to try.
 *
 * `pathname` is `/` for a bare origin and keeps any trailing slashes the value carried, so
 * stripping them here is what makes `…:4100`, `…:4100/` and `…:4100///` one value.
 */
const originAndPath = (url: URL): string =>
    `${url.origin}${url.pathname}`.replace(TRAILING_SLASHES, '');

function baseUrlFrom(value: string): BaseUrlResult {
    let url: URL;

    try {
        url = new URL(value);
    } catch {
        return { message: PROTOCOL_MESSAGE, ok: false };
    }

    if (!ALLOWED_PROTOCOLS.includes(url.protocol)) {
        return { message: PROTOCOL_MESSAGE, ok: false };
    }
    if (!LOOPBACK_HOSTNAMES.includes(url.hostname)) {
        return { message: LOOPBACK_MESSAGE, ok: false };
    }
    // Checked last of the three authority rules, so it is the message a credentialed
    // non-loopback URL gets wrong first. `url.origin` excludes userinfo, so the derive above
    // would drop these silently rather than echo them -- safe, and still not what the
    // operator asked for.
    if (url.username !== '' || url.password !== '') {
        return { message: CREDENTIALS_MESSAGE, ok: false };
    }
    // Tested on the raw value, not on `url.search` and `url.hash`: both are the empty
    // string for a bare `?` or `#`, so a property check accepts `http://127.0.0.1:4100?`
    // and the value then builds `http://127.0.0.1:4100?/health`, which addresses nothing.
    // Rejected rather than dropped: someone who typed a query meant something by it.
    if (QUERY_OR_FRAGMENT.test(value)) {
        return { message: ORIGIN_MESSAGE, ok: false };
    }

    return { ok: true, value: originAndPath(url) };
}

export function parseHarnessArguments(argv: string[]): HarnessArgumentsResult {
    let runs = DEFAULT_RUNS;
    let baseUrl: string | undefined;

    for (let index = 0; index < argv.length; index += 2) {
        const flag = argv[index];
        const value = argv[index + 1];

        if (flag !== '--runs' && flag !== '--base-url') {
            return fail(`Unknown argument ${flag}. Supported flags: --runs, --base-url.`);
        }
        if (value === undefined) {
            return fail(`${flag} requires a value.`);
        }
        if (flag === '--runs') {
            if (!POSITIVE_INTEGER.test(value)) {
                return fail('--runs must be a positive integer.');
            }
            runs = Number(value);
            if (runs > MAX_RUNS) {
                return fail(`--runs must be at most ${MAX_RUNS}.`);
            }
        } else {
            const parsed = baseUrlFrom(value);

            if (!parsed.ok) {
                return fail(parsed.message);
            }
            baseUrl = parsed.value;
        }
    }

    return { ok: true, value: baseUrl === undefined ? { runs } : { runs, baseUrl } };
}
