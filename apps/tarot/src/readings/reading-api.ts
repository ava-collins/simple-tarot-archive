import {
    createOneCardReadingRequest,
    createTarotApiClient,
    type CreateOneCardReadingInput,
    type ReadingDetailResponse,
    type ReadingHistoryResponse,
    type ReadingResponse
} from '@simpletarot/hooks/server';

import { getTarotApiConfig } from '@/config/tarot-api-config';

// Device-side reading calls: the app sends the signed-in user's access token straight to the
// API Gateway HTTP API, which owns every authorization decision.
const createClient = (accessToken: string) =>
    createTarotApiClient({
        ...getTarotApiConfig(),
        accessToken
    });

export async function listReadings(accessToken: string): Promise<ReadingHistoryResponse> {
    return createClient(accessToken).listReadings();
}

export async function getReading({
    accessToken,
    entryId
}: {
    accessToken: string;
    entryId: string;
}): Promise<ReadingDetailResponse> {
    return createClient(accessToken).getReading(entryId);
}

export async function createOneCardReading({
    accessToken,
    question
}: CreateOneCardReadingInput): Promise<ReadingResponse> {
    return createClient(accessToken).createReading(createOneCardReadingRequest(question));
}
