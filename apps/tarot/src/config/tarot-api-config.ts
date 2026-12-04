import {
    TAROT_API_ENV_KEYS,
    trimTrailingSlashes,
    type AvatarApiConfig,
    type TarotApiConfig
} from '@simpletarot/hooks/server';

// Read with dot notation so Expo inlines the value into the app bundle; a computed
// (bracket) env read is undefined in a store build.
const getApiBaseUrl = () => {
    const value = process.env.EXPO_PUBLIC_TAROT_API_URL?.trim();

    if (!value) {
        throw new Error(
            `Missing required Expo public API config: ${TAROT_API_ENV_KEYS.apiUrl}`
        );
    }

    return trimTrailingSlashes(value);
};

export function getTarotApiConfig(): TarotApiConfig {
    return {
        baseUrl: getApiBaseUrl()
    };
}

export function getAvatarApiConfig(): AvatarApiConfig {
    return {
        baseUrl: getApiBaseUrl()
    };
}
