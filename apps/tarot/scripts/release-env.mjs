// Values a store build must carry inlined in its JavaScript bundle. Keep in step with the
// dot-notation reads in src/config/tarot-api-config.ts and src/auth/cognito-config.ts.
export const RELEASE_ENV_KEYS = Object.freeze([
    'EXPO_PUBLIC_TAROT_API_URL',
    'EXPO_PUBLIC_AWS_REGION',
    'EXPO_PUBLIC_COGNITO_USER_POOL_ID',
    'EXPO_PUBLIC_COGNITO_CLIENT_ID',
    'EXPO_PUBLIC_COGNITO_DOMAIN',
    'EXPO_PUBLIC_COGNITO_ISSUER',
    'EXPO_PUBLIC_COGNITO_REDIRECT_PATH',
    'EXPO_PUBLIC_COGNITO_LOGOUT_PATH'
]);

/**
 * @param {Record<string, string | undefined>} env
 * @returns {string[]} keys with no value in env (the check cannot judge them)
 */
export function findUnsetKeys(env) {
    return RELEASE_ENV_KEYS.filter(key => !env[key]?.trim());
}

/**
 * @param {string} bundleText
 * @param {Record<string, string | undefined>} env
 * @returns {string[]} keys set in env whose value is not in the bundle
 */
export function findMissingInlinedValues(bundleText, env) {
    return RELEASE_ENV_KEYS.filter(key => {
        const value = env[key]?.trim();

        return Boolean(value) && !bundleText.includes(value);
    });
}
