import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@simpletarot/hooks/server', async importOriginal => {
    const actual = await importOriginal<typeof import('@simpletarot/hooks/server')>();

    return {
        ...actual,
        createAvatarApiClient: vi.fn()
    };
});
vi.mock('@/config/tarot-api-config', () => ({
    getAvatarApiConfig: vi.fn(() => ({
        baseUrl: 'https://api.example.com'
    }))
}));

import { createAvatarApiClient } from '@simpletarot/hooks/server';
import * as avatarApi from './avatar-api';

const createClientMock = vi.mocked(createAvatarApiClient);

describe('avatar API', () => {
    beforeEach(() => {
        createClientMock.mockReset();
    });

    it('loads avatar thumbnails through the existing API client with the access token', async () => {
        const response = {
            thumbnails: ['https://example.com/a.png']
        };
        const listAvatarThumbnails = vi.fn().mockResolvedValue(response);
        createClientMock.mockReturnValue({
            listAvatarThumbnails
        });

        await expect(avatarApi.listAvatarThumbnails('access-token')).resolves.toEqual(response);

        expect(createClientMock).toHaveBeenCalledWith({
            accessToken: 'access-token',
            baseUrl: 'https://api.example.com'
        });
        expect(listAvatarThumbnails).toHaveBeenCalledOnce();
    });

    it('propagates client errors unchanged', async () => {
        createClientMock.mockReturnValue({
            listAvatarThumbnails: vi.fn().mockRejectedValue(new Error('Unauthorized'))
        });

        await expect(avatarApi.listAvatarThumbnails('expired-token')).rejects.toThrow(
            'Unauthorized'
        );
    });
});
