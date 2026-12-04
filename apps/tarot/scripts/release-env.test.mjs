import { describe, expect, it } from 'vitest';

import { RELEASE_ENV_KEYS, findMissingInlinedValues, findUnsetKeys } from './release-env.mjs';

const env = {
    EXPO_PUBLIC_TAROT_API_URL: 'https://abc123.execute-api.us-east-2.amazonaws.com',
    EXPO_PUBLIC_AWS_REGION: 'us-east-2',
    EXPO_PUBLIC_COGNITO_USER_POOL_ID: 'us-east-2_Pool',
    EXPO_PUBLIC_COGNITO_CLIENT_ID: 'client123',
    EXPO_PUBLIC_COGNITO_DOMAIN: 'https://tarot.auth.us-east-2.amazoncognito.com',
    EXPO_PUBLIC_COGNITO_ISSUER: 'https://cognito-idp.us-east-2.amazonaws.com/us-east-2_Pool',
    EXPO_PUBLIC_COGNITO_REDIRECT_PATH: 'auth/callback',
    EXPO_PUBLIC_COGNITO_LOGOUT_PATH: 'auth/sign-out'
};

// Expo inlines each raw value as a string literal.
const bundleWith = values => `var a=${JSON.stringify(Object.values(values))};`;

describe('release env guard', () => {
    it('covers the API URL and the seven Cognito keys', () => {
        expect(RELEASE_ENV_KEYS).toEqual(Object.keys(env));
    });

    it('finds nothing missing when every value is inlined', () => {
        expect(findMissingInlinedValues(bundleWith(env), env)).toEqual([]);
    });

    it('names a key whose value is absent from the bundle', () => {
        const { EXPO_PUBLIC_COGNITO_CLIENT_ID: _omitted, ...rest } = env;

        expect(findMissingInlinedValues(bundleWith(rest), env)).toEqual([
            'EXPO_PUBLIC_COGNITO_CLIENT_ID'
        ]);
    });

    it('names a key that is unset or blank in the environment', () => {
        expect(findUnsetKeys({ ...env, EXPO_PUBLIC_AWS_REGION: '  ' })).toEqual([
            'EXPO_PUBLIC_AWS_REGION'
        ]);
        expect(findUnsetKeys(env)).toEqual([]);
    });

    it('does not report an unset key as missing from the bundle', () => {
        const { EXPO_PUBLIC_AWS_REGION: _unset, ...rest } = env;

        expect(findMissingInlinedValues(bundleWith(env), rest)).toEqual([]);
    });
});
