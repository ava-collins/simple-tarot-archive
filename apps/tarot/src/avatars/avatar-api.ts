import { createAvatarApiClient, type AvatarsResponse } from '@simpletarot/hooks/server';

import { getAvatarApiConfig } from '@/config/tarot-api-config';

// Device-side avatar thumbnail discovery, authorized by the user's access token at API Gateway.
export async function listAvatarThumbnails(accessToken: string): Promise<AvatarsResponse> {
    return createAvatarApiClient({
        ...getAvatarApiConfig(),
        accessToken
    }).listAvatarThumbnails();
}
