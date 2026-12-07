import { describe, expect, it } from 'vitest';
import type { ExplicitBedrockConfig } from '../bedrock/explicit-rag-types';
import { intentBedrockConfigFor } from './intent-bedrock-config';

const bedrockConfig: ExplicitBedrockConfig = {
    knowledgeBaseId: 'kb-123',
    maxAttempts: 5,
    modelArn: 'arn:aws:bedrock:us-east-2:000000000000:application-inference-profile/test',
    region: 'us-east-2',
    retrievalResults: 5
};

describe('intentBedrockConfigFor', () => {
    it('bounds the intent call to a single attempt', () => {
        // The intent call is allowed to fail; the generation call that follows it is not,
        // and both draw on one account-level Bedrock token bucket. Retrying the call that
        // may fail open makes the throttle the querent actually sees more likely, so the
        // deadline alone is not enough: it bounds how long a failure costs, not how much.
        expect(intentBedrockConfigFor(bedrockConfig).maxAttempts).toBe(1);
    });

    it('changes nothing else about the runtime configuration', () => {
        expect(intentBedrockConfigFor(bedrockConfig)).toEqual({
            ...bedrockConfig,
            maxAttempts: 1
        });
    });

    it('leaves the configuration it was given untouched', () => {
        intentBedrockConfigFor(bedrockConfig);

        expect(bedrockConfig.maxAttempts).toBe(5);
    });
});
