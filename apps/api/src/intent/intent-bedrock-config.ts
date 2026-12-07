import type { ExplicitBedrockConfig } from '../bedrock/explicit-rag-types';
import { INTENT_MAX_ATTEMPTS } from './constants';

/**
 * The runtime configuration for the intent call's own Bedrock client. Derived from the
 * generation configuration so region and model stay in step, with only the retry budget
 * replaced: see `INTENT_MAX_ATTEMPTS` for why the two calls must not share one.
 */
export const intentBedrockConfigFor = (
    config: ExplicitBedrockConfig
): ExplicitBedrockConfig => ({
    ...config,
    maxAttempts: INTENT_MAX_ATTEMPTS
});
