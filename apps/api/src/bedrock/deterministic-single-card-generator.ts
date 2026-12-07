import { buildExplicitGenerationPrompt } from '../composer/prompt-builder';
import type { IntentAnalyzer } from '../intent/intent-analyzer';
import type { AppLogger } from '../logger';
import { logger } from '../logger';
import {
    GENERATION_TEMPERATURE,
    MAX_FACETED_GENERATION_TOKENS
} from './constants';
import type {
    ConverseCallOptions,
    ConverseGenerator,
    ExplicitRagReadingGenerator
} from './explicit-rag-types';

type DeterministicSingleCardGeneratorOptions = {
    analyzer: IntentAnalyzer;
    converse: ConverseGenerator;
    logInfo?: AppLogger['logInfo'];
};

/**
 * A faceted reading returns up to 1 + MAX_INTENT_FACETS lines, so it alone needs the raised
 * cap. Every other mode keeps the default inference of a two-line reading.
 */
const FACETED_CALL_OPTIONS: ConverseCallOptions = {
    inference: {
        maxTokens: MAX_FACETED_GENERATION_TOKENS,
        temperature: GENERATION_TEMPERATURE
    }
};

/**
 * The schema-2 single-card chain: classify the question, then generate once with whichever
 * prompt the classification selected.
 *
 * It fails OPEN, unlike the corpus path around it. Fail-closed exists to protect corpus
 * correctness — never serve a reading built from a stale or cross-version corpus. A missing
 * intent classification threatens no such correctness: it costs personalisation only. So a
 * rejected, timed-out, or failed intent call drops back to today's two-line reading and
 * records `intentFallback`, rather than failing the request.
 */
export function createDeterministicSingleCardGenerator({
    analyzer,
    converse,
    logInfo = logger.logInfo
}: DeterministicSingleCardGeneratorOptions): ExplicitRagReadingGenerator {
    return {
        async generateReading(input) {
            const question = input.request.question?.trim() ?? '';
            // No question means no chain at all: there is nothing to classify, and this is
            // not a fallback — nothing was attempted.
            const outcome =
                question.length === 0
                    ? undefined
                    : await analyzer.analyze(question, input.requestId);
            const intent = outcome?.ok === true ? outcome.analysis : undefined;
            const fallback = outcome !== undefined && !outcome.ok;
            const prompt = buildExplicitGenerationPrompt(
                input.request,
                input.context,
                [],
                intent
            );
            const generation = await converse.generate(
                prompt,
                input.requestId,
                ...(intent?.mode === 'faceted' ? [FACETED_CALL_OPTIONS] : [])
            );

            logInfo('Deterministic single-card generation completed.', {
                ...(intent === undefined
                    ? {}
                    : {
                          intentFacetCount: intent.facets.length,
                          intentMode: intent.mode
                      }),
                ...(fallback ? { intentFallback: true } : {}),
                requestId: input.requestId
            });

            return {
                generated: generation.generated,
                ...(intent === undefined ? {} : { intent }),
                ...(fallback ? { intentFallback: true as const } : {}),
                trace: {
                    mode: 'deterministic',
                    generation: generation.trace,
                    prompt
                }
            };
        }
    };
}
