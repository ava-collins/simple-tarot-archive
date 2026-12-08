import { describe, expect, it } from 'vitest';
import { redactSecrets } from './redact-secrets';

describe('redactSecrets', () => {
    it('redacts an inference profile arn', () => {
        const text = redactSecrets(
            'modelArn=arn:aws:bedrock:us-east-2:123456789012:application-inference-profile/abc123'
        );
        expect(text).not.toMatch(/arn:aws/);
        expect(text).not.toMatch(/123456789012/);
        expect(text).toContain('[redacted-arn]');
    });
    it('redacts a bare account id with no arn around it', () => {
        expect(redactSecrets('account 123456789012 denied')).toBe(
            'account [redacted-account-id] denied'
        );
    });
    it('redacts every occurrence, not just the first', () => {
        const text = redactSecrets(
            'arn:aws:s3:::bucket then arn:aws:bedrock:us-east-2:123456789012:foo'
        );
        expect(text.match(/\[redacted-arn\]/g)).toHaveLength(2);
    });
    it('redacts an uppercase arn token', () => {
        expect(redactSecrets('ARN:AWS:bedrock:us-east-2:123456789012:foo')).toBe(
            '[redacted-arn]'
        );
    });
    it('redacts an account id after an underscore', () => {
        expect(redactSecrets('acct_123456789012')).toBe('acct_[redacted-account-id]');
    });
    it('redacts an account id after a letter', () => {
        expect(redactSecrets('id123456789012')).toBe('id[redacted-account-id]');
    });
    it('redacts the account id in a url-encoded arn', () => {
        const text = redactSecrets(
            'arn%3Aaws%3Abedrock%3Aus-east-2%3A123456789012%3Afoo'
        );
        expect(text).not.toMatch(/123456789012/);
        expect(text).toContain('[redacted-account-id]');
    });
    it('leaves a 13-digit timestamp unchanged', () => {
        expect(redactSecrets('startedAt=1733649600000')).toBe('startedAt=1733649600000');
    });
    it('leaves text with no secrets unchanged', () => {
        expect(redactSecrets('API server ready. port=4100')).toBe(
            'API server ready. port=4100'
        );
    });
});
