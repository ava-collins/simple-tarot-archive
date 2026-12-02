'use client';

import { useEffect, useState } from 'react';

import type { ReadingDetailResponse } from './reading-contracts';

export type ReadingDetailStatus = 'idle' | 'loading' | 'ready' | 'error';

export type GetReading = (input: {
    accessToken: string;
    entryId: string;
}) => Promise<ReadingDetailResponse>;

export type UseReadingDetailOptions = {
    accessToken: string | null | undefined;
    entryId: string | undefined;
    getReading: GetReading;
};

export type UseReadingDetailResult = {
    reading: ReadingDetailResponse | null;
    status: ReadingDetailStatus;
};

const IDLE: UseReadingDetailResult = { reading: null, status: 'idle' };

export function useReadingDetail({
    accessToken,
    entryId,
    getReading
}: UseReadingDetailOptions): UseReadingDetailResult {
    const [result, setResult] = useState<UseReadingDetailResult>(IDLE);

    useEffect(() => {
        if (!accessToken || !entryId) {
            setResult(IDLE);

            return;
        }

        let cancelled = false;

        setResult({ reading: null, status: 'loading' });

        getReading({ accessToken, entryId }).then(
            reading => {
                if (!cancelled) {
                    setResult({ reading, status: 'ready' });
                }
            },
            () => {
                if (!cancelled) {
                    setResult({ reading: null, status: 'error' });
                }
            }
        );

        return () => {
            cancelled = true;
        };
    }, [accessToken, entryId, getReading]);

    return result;
}
