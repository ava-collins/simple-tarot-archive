const ARN_PATTERN = /arn:aws[\w-]*:[^\s"'`<>,;()[\]{}]+/gi;
/**
 * Lookarounds, not `\b`: digits and letters are both `\w`, so `\b` does not fire between
 * them and would miss `acct_123456789012`, `id123456789012` or a URL-encoded ARN such as
 * `...%3A123456789012%3A...`. These lookarounds check only for an adjacent *digit*, so a
 * longer numeric run such as a 13-digit epoch-millisecond timestamp stays intact. Do not
 * "simplify" this back to `\b`.
 */
const ACCOUNT_ID_PATTERN = /(?<!\d)\d{12}(?!\d)/g;

const ARN_PLACEHOLDER = '[redacted-arn]';
const ACCOUNT_ID_PLACEHOLDER = '[redacted-account-id]';

/**
 * Removes AWS ARNs and bare 12-digit account ids from text. Everything the harness prints,
 * logs or writes passes through this, because the inference profile ARN (which embeds the
 * account id) is carried in every reading response and logged by the API on every call.
 *
 * The order is deliberate: ARNs go first, so the account id inside one disappears with it
 * and is reported as an ARN. The second pass then only sees an id that arrived on its own.
 * Reversing them would turn every ARN into a half-redacted token.
 */
export function redactSecrets(text: string): string {
    return text
        .replace(ARN_PATTERN, ARN_PLACEHOLDER)
        .replace(ACCOUNT_ID_PATTERN, ACCOUNT_ID_PLACEHOLDER);
}
