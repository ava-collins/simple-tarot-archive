export type CognitoConfig = {
  awsRegion: string;
  userPoolId: string;
  clientId: string;
  domain: string;
  issuer: string;
  redirectPath: string;
  logoutPath: string;
};

// Each EXPO_PUBLIC_* value must be read with dot notation so Expo inlines it into the
// app bundle; a computed (bracket) env read is undefined in a store build.
function requireValue(key: string, value: string | undefined) {
  const trimmed = value?.trim();

  if (!trimmed) {
    throw new Error(`Missing required Expo public Cognito config: ${key}`);
  }

  return trimmed;
}

export function getCognitoConfig(): CognitoConfig {
  return {
    awsRegion: requireValue('EXPO_PUBLIC_AWS_REGION', process.env.EXPO_PUBLIC_AWS_REGION),
    userPoolId: requireValue('EXPO_PUBLIC_COGNITO_USER_POOL_ID', process.env.EXPO_PUBLIC_COGNITO_USER_POOL_ID),
    clientId: requireValue('EXPO_PUBLIC_COGNITO_CLIENT_ID', process.env.EXPO_PUBLIC_COGNITO_CLIENT_ID),
    domain: requireValue('EXPO_PUBLIC_COGNITO_DOMAIN', process.env.EXPO_PUBLIC_COGNITO_DOMAIN).replace(/^https?:\/\//, ''),
    issuer: requireValue('EXPO_PUBLIC_COGNITO_ISSUER', process.env.EXPO_PUBLIC_COGNITO_ISSUER),
    redirectPath: requireValue('EXPO_PUBLIC_COGNITO_REDIRECT_PATH', process.env.EXPO_PUBLIC_COGNITO_REDIRECT_PATH),
    logoutPath: requireValue('EXPO_PUBLIC_COGNITO_LOGOUT_PATH', process.env.EXPO_PUBLIC_COGNITO_LOGOUT_PATH)
  };
}
