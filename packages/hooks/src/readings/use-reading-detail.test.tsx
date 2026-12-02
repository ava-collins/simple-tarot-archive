import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ReadingDetailResponse } from './reading-contracts';
import {
    useReadingDetail,
    type GetReading,
    type UseReadingDetailResult
} from './use-reading-detail';

const detailFor = (entryId: string): ReadingDetailResponse => ({
    createdAt: '2026-07-02T14:00:00.000Z',
    entryId,
    question: 'What should I notice today?',
    reading: {
        citations: [],
        metadata: { itemCount: 1, mode: 'local' },
        positions: [
            {
                cardIndex: 0,
                cardName: 'Fool',
                position: 'guidance',
                reversed: false,
                text: 'The Fool upright invites a curious first step.'
            }
        ],
        readingId: 'local-single_card-0',
        spread: 'single_card',
        summary: 'A clear beginning asks for curiosity.'
    }
});

const deferred = <T,>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(res => {
        resolve = res;
    });

    return { promise, resolve };
};

function HookProbe({
    accessToken,
    entryId,
    getReading,
    onRender
}: {
    accessToken: string | null | undefined;
    entryId: string | undefined;
    getReading: GetReading;
    onRender: (result: UseReadingDetailResult) => void;
}) {
    onRender(useReadingDetail({ accessToken, entryId, getReading }));

    return null;
}

describe('useReadingDetail', () => {
    beforeEach(() => {
        (
            globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
        ).IS_REACT_ACT_ENVIRONMENT = true;
        const consoleError = console.error;

        vi.spyOn(console, 'error').mockImplementation((message?: unknown, ...args) => {
            if (
                typeof message === 'string' &&
                message.includes('react-test-renderer is deprecated')
            ) {
                return;
            }

            consoleError(message, ...args);
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('stays idle without an access token', async () => {
        const getReading = vi.fn<GetReading>();
        let result: UseReadingDetailResult | undefined;

        await act(async () => {
            TestRenderer.create(
                <HookProbe
                    accessToken={undefined}
                    entryId="e1"
                    getReading={getReading}
                    onRender={next => {
                        result = next;
                    }}
                />
            );
        });

        expect(result).toEqual({ reading: null, status: 'idle' });
        expect(getReading).not.toHaveBeenCalled();
    });

    it('loads the reading once a token is present', async () => {
        const request = deferred<ReadingDetailResponse>();
        const getReading = vi.fn<GetReading>().mockReturnValue(request.promise);
        const statuses: string[] = [];
        let result: UseReadingDetailResult | undefined;

        await act(async () => {
            TestRenderer.create(
                <HookProbe
                    accessToken="token"
                    entryId="e1"
                    getReading={getReading}
                    onRender={next => {
                        result = next;
                        statuses.push(next.status);
                    }}
                />
            );
        });

        expect(result?.status).toBe('loading');

        await act(async () => {
            request.resolve(detailFor('e1'));
        });

        expect(getReading).toHaveBeenCalledWith({ accessToken: 'token', entryId: 'e1' });
        expect(result).toEqual({ reading: detailFor('e1'), status: 'ready' });
        expect(statuses).toContain('loading');
    });

    it('reports error when the fetch rejects', async () => {
        const getReading = vi
            .fn<GetReading>()
            .mockRejectedValue(new Error('Reading not found.'));
        let result: UseReadingDetailResult | undefined;

        await act(async () => {
            TestRenderer.create(
                <HookProbe
                    accessToken="token"
                    entryId="missing"
                    getReading={getReading}
                    onRender={next => {
                        result = next;
                    }}
                />
            );
        });

        expect(result).toEqual({ reading: null, status: 'error' });
    });

    it('ignores a stale response after entryId changes', async () => {
        const first = deferred<ReadingDetailResponse>();
        const second = deferred<ReadingDetailResponse>();
        const getReading = vi
            .fn<GetReading>()
            .mockReturnValueOnce(first.promise)
            .mockReturnValueOnce(second.promise);
        let result: UseReadingDetailResult | undefined;
        let renderer: ReactTestRenderer | undefined;
        const onRender = (next: UseReadingDetailResult) => {
            result = next;
        };

        await act(async () => {
            renderer = TestRenderer.create(
                <HookProbe
                    accessToken="token"
                    entryId="e1"
                    getReading={getReading}
                    onRender={onRender}
                />
            );
        });

        await act(async () => {
            renderer?.update(
                <HookProbe
                    accessToken="token"
                    entryId="e2"
                    getReading={getReading}
                    onRender={onRender}
                />
            );
        });

        await act(async () => {
            second.resolve(detailFor('e2'));
        });
        await act(async () => {
            first.resolve(detailFor('e1'));
        });

        expect(getReading).toHaveBeenCalledTimes(2);
        expect(result?.status).toBe('ready');
        expect(result?.reading?.entryId).toBe('e2');
    });
});
