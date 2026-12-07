import type { S3Client } from '@aws-sdk/client-s3';
import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { ComposerUnavailableError } from './errors';
import {
    createS3ArtifactReader,
    defaultS3Client
} from './s3-artifact-reader';

const bytes = (...values: number[]) => Uint8Array.from(values);

describe('defaultS3Client', () => {
    it('resolves the region it was given rather than the ambient one', async () => {
        // The corpus bucket lives in the Bedrock region, which is not necessarily the
        // region the caller's profile or environment resolves to. A client built without
        // one reaches for the wrong endpoint and S3 answers PermanentRedirect, which the
        // composer can only report as a 503.
        const client = defaultS3Client('eu-west-3') as unknown as S3Client;

        await expect(client.config.region()).resolves.toBe('eu-west-3');
    });
});

describe('createS3ArtifactReader', () => {
    it('reads exact bytes with the configured bucket and requested key', async () => {
        const send = vi.fn().mockResolvedValue({
            Body: Readable.from([bytes(1, 2), bytes(3, 4)]),
            ContentLength: 4
        });
        const reader = createS3ArtifactReader({
            bucketName: 'invented-corpus-bucket',
            region: 'eu-west-3',
            client: { send }
        });

        await expect(reader.readObject('safe/object.json', 4)).resolves.toEqual(
            bytes(1, 2, 3, 4)
        );
        expect(send).toHaveBeenCalledTimes(1);
        expect(send.mock.calls[0]?.[0].input).toEqual({
            Bucket: 'invented-corpus-bucket',
            Key: 'safe/object.json'
        });
    });

    it('rejects content length above the requested bound before reading', async () => {
        const body = Readable.from([bytes(1, 2, 3)]);
        const iterator = vi.spyOn(body, Symbol.asyncIterator);
        const reader = createS3ArtifactReader({
            bucketName: 'invented-corpus-bucket',
            region: 'eu-west-3',
            client: {
                send: vi.fn().mockResolvedValue({ Body: body, ContentLength: 5 })
            }
        });

        await expect(reader.readObject('safe/object.json', 4)).rejects.toBeInstanceOf(
            ComposerUnavailableError
        );
        expect(iterator).not.toHaveBeenCalled();
    });

    it('rejects a stream that grows beyond the requested bound', async () => {
        const reader = createS3ArtifactReader({
            bucketName: 'invented-corpus-bucket',
            region: 'eu-west-3',
            client: {
                send: vi.fn().mockResolvedValue({
                    Body: Readable.from([bytes(1, 2, 3), bytes(4, 5)])
                })
            }
        });

        await expect(reader.readObject('safe/object.json', 4)).rejects.toMatchObject({
            reason: 'COMPOSER_OBJECT_TOO_LARGE',
            status: 503
        });
    });

    it('maps a missing body and SDK failures to safe availability errors', async () => {
        const missingBody = createS3ArtifactReader({
            bucketName: 'invented-corpus-bucket',
            region: 'eu-west-3',
            client: { send: vi.fn().mockResolvedValue({}) }
        });
        const sdkFailure = createS3ArtifactReader({
            bucketName: 'invented-corpus-bucket',
            region: 'eu-west-3',
            client: { send: vi.fn().mockRejectedValue(new Error('private SDK detail')) }
        });

        await expect(missingBody.readObject('safe/object.json', 4)).rejects.toMatchObject({
            message: 'Tarot reading context is temporarily unavailable.'
        });
        await expect(sdkFailure.readObject('safe/object.json', 4)).rejects.toMatchObject({
            message: 'Tarot reading context is temporarily unavailable.'
        });
    });
});

