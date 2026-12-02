'use server';

import 'server-only';

import {
    createOneCardReadingRequest,
    createTarotApiClient,
    type CreateOneCardReadingInput,
    type ReadingDetailResponse,
    type ReadingHistoryResponse,
    type ReadingResponse
} from '@simpletarot/hooks/server';
import { getTarotApiConfig } from '@/config/tarot-api-config';

const createServerClient = (accessToken: string) =>
    createTarotApiClient({
        ...getTarotApiConfig(),
        accessToken
    });

export async function listReadingsOnServer(
    accessToken: string
): Promise<ReadingHistoryResponse> {
    return createServerClient(accessToken).listReadings();
}

export async function getReadingOnServer({
    accessToken,
    entryId
}: {
    accessToken: string;
    entryId: string;
}): Promise<ReadingDetailResponse> {
    return createServerClient(accessToken).getReading(entryId);
}

export async function createOneCardReadingOnServer({
    accessToken,
    question
}: CreateOneCardReadingInput): Promise<ReadingResponse> {
    return createServerClient(accessToken).createReading(
        createOneCardReadingRequest(question)
    );
}
