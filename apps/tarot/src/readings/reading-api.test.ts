import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@simpletarot/hooks/server', async importOriginal => {
    const actual = await importOriginal<typeof import('@simpletarot/hooks/server')>();

    return {
        ...actual,
        createTarotApiClient: vi.fn()
    };
});
vi.mock('@/config/tarot-api-config', () => ({
    getTarotApiConfig: vi.fn(() => ({
        baseUrl: 'https://api.example.com'
    }))
}));

import { createTarotApiClient } from '@simpletarot/hooks/server';
import * as readingApi from './reading-api';

const createClientMock = vi.mocked(createTarotApiClient);

describe('reading API', () => {
    beforeEach(() => {
        createClientMock.mockReset();
    });

    it('gets one reading through the existing API client with the access token', async () => {
        const response = {
            createdAt: '2026-07-02T14:00:00.000Z',
            entryId: 'e1',
            reading: {
                citations: [],
                metadata: { itemCount: 1, mode: 'local' as const },
                positions: [],
                readingId: 'local-single_card-0',
                spread: 'single_card',
                summary: 'A clear beginning.'
            }
        };
        const getReading = vi.fn().mockResolvedValue(response);
        createClientMock.mockReturnValue({
            createReading: vi.fn(),
            getReading,
            listReadings: vi.fn()
        });

        await expect(
            readingApi.getReading({ accessToken: 'access-token', entryId: 'e1' })
        ).resolves.toEqual(response);
        expect(createClientMock).toHaveBeenCalledWith({
            accessToken: 'access-token',
            baseUrl: 'https://api.example.com'
        });
        expect(getReading).toHaveBeenCalledWith('e1');
    });

    it('lists readings through the existing API client with the access token', async () => {
        const response = { readings: [] };
        const listReadings = vi.fn().mockResolvedValue(response);
        createClientMock.mockReturnValue({
            createReading: vi.fn(),
            getReading: vi.fn(),
            listReadings
        });

        await expect(readingApi.listReadings('access-token')).resolves.toEqual(response);

        expect(createClientMock).toHaveBeenCalledWith({
            accessToken: 'access-token',
            baseUrl: 'https://api.example.com'
        });
        expect(listReadings).toHaveBeenCalledOnce();
    });

    it('creates the canonical one-card reading request through the existing API client', async () => {
        const response = {
            citations: [],
            metadata: { itemCount: 1, mode: 'local' as const },
            positions: [],
            readingId: 'reading-1',
            spread: 'single_card',
            summary: 'A clear beginning.'
        };
        const createReading = vi.fn().mockResolvedValue(response);
        createClientMock.mockReturnValue({
            createReading,
            getReading: vi.fn(),
            listReadings: vi.fn()
        });

        await expect(
            readingApi.createOneCardReading({
                accessToken: 'access-token',
                question: '  What should I notice today?  '
            })
        ).resolves.toEqual(response);

        expect(createReading).toHaveBeenCalledWith({
            spread: 'single_card',
            question: 'What should I notice today?',
            items: [
                {
                    cardIndex: expect.any(Number),
                    cardName: expect.any(String),
                    position: 'guidance',
                    reversed: false
                }
            ]
        });

        const [request] = createReading.mock.calls[0];
        const [item] = request.items;

        expect(item.cardIndex).toBeGreaterThanOrEqual(0);
        expect(item.cardIndex).toBeLessThanOrEqual(77);
    });

    it('omits a blank question from the request payload', async () => {
        const createReading = vi.fn().mockResolvedValue({
            citations: [],
            metadata: { itemCount: 1, mode: 'local' as const },
            positions: [],
            readingId: 'reading-1',
            spread: 'single_card',
            summary: 'A clear beginning.'
        });
        createClientMock.mockReturnValue({
            createReading,
            getReading: vi.fn(),
            listReadings: vi.fn()
        });

        await readingApi.createOneCardReading({
            accessToken: 'access-token',
            question: '   '
        });

        expect(createReading).toHaveBeenCalledWith({
            spread: 'single_card',
            items: [
                {
                    cardIndex: expect.any(Number),
                    cardName: expect.any(String),
                    position: 'guidance',
                    reversed: false
                }
            ]
        });
    });

    it('propagates client errors unchanged', async () => {
        createClientMock.mockReturnValue({
            createReading: vi.fn(),
            getReading: vi.fn(),
            listReadings: vi.fn().mockRejectedValue(new Error('Unauthorized'))
        });

        await expect(readingApi.listReadings('expired-token')).rejects.toThrow('Unauthorized');
    });
});
