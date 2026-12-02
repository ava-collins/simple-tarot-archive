import { describe, expect, it } from 'vitest';
import { decodeReadingEntryId, encodeReadingEntryId } from './reading-entry-id';

const base64url = (value: string) => Buffer.from(value, 'utf8').toString('base64url');

describe('reading entry id', () => {
    it('round-trips createdAt and readingId', () => {
        const key = {
            createdAt: '2026-07-02T14:00:00.000Z',
            readingId: 'bedrock-single_card-42'
        };

        expect(decodeReadingEntryId(encodeReadingEntryId(key))).toEqual(key);
    });

    it('produces URL-safe output', () => {
        expect(
            encodeReadingEntryId({
                createdAt: '2026-07-02T14:00:00.000Z',
                readingId: 'bedrock-single_card-42'
            })
        ).toMatch(/^[A-Za-z0-9_-]+$/);
    });

    it.each([
        ['empty', ''],
        ['non-base64url characters', '***'],
        ['no separator', base64url('no-separator')],
        ['non-date createdAt', base64url('not-a-date#local-single_card-0')],
        ['empty readingId', base64url('2026-07-02T14:00:00.000Z#')],
        ['date without time', base64url('2026-07-02#local-single_card-0')],
        ['unsafe readingId', base64url('2026-07-02T14:00:00.000Z#bad id/../x')]
    ])('rejects malformed ids: %s', (_label, entryId) => {
        expect(decodeReadingEntryId(entryId)).toBeNull();
    });
});
