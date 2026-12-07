import type { ConverseGenerator } from '../bedrock/explicit-rag-types';
import type { AppLogger } from '../logger';
import { logger } from '../logger';
import {
    INTENT_DEADLINE_MS,
    INTENT_TEMPERATURE,
    MAX_INTENT_TOKENS
} from './constants';
import type { IntentAnalysis } from './contracts';
import { buildIntentPrompt } from './intent-prompt';
import { validateIntentAnalysis } from './intent-validator';

export type IntentAnalysisOutcome =
    | { ok: true; analysis: IntentAnalysis }
    | { ok: false; reason: string };

export type IntentAnalyzer = {
    analyze(question: string, requestId?: string): Promise<IntentAnalysisOutcome>;
};

type IntentAnalyzerOptions = {
    converse: ConverseGenerator;
    /** Overridable so the deadline path is testable without a real wait. */
    deadlineMs?: number;
    logInfo?: AppLogger['logInfo'];
};

export function createIntentAnalyzer({
    converse,
    deadlineMs = INTENT_DEADLINE_MS,
    logInfo = logger.logInfo
}: IntentAnalyzerOptions): IntentAnalyzer {
    return {
        async analyze(question, requestId) {
            // Never throws: every failure is an outcome, so the caller's fail-open is a
            // branch rather than a try/catch wrapped around the whole chain.
            const abortSignal = AbortSignal.timeout(deadlineMs);

            try {
                const generation = await converse.generate(
                    buildIntentPrompt(question),
                    requestId,
                    {
                        abortSignal,
                        inference: {
                            maxTokens: MAX_INTENT_TOKENS,
                            temperature: INTENT_TEMPERATURE
                        }
                    }
                );
                const validation = validateIntentAnalysis(
                    generation.generated.text
                );

                if (!validation.ok) {
                    logInfo('Intent analysis rejected.', {
                        accepted: false,
                        durationMs: generation.trace.durationMs,
                        reason: validation.reason,
                        requestId
                    });

                    return { ok: false, reason: validation.reason };
                }

                logInfo('Intent analysis accepted.', {
                    accepted: true,
                    durationMs: generation.trace.durationMs,
                    domainCount: validation.value.domains.length,
                    facetCount: validation.value.facets.length,
                    mode: validation.value.mode,
                    requestId
                });

                return { ok: true, analysis: validation.value };
            } catch {
                const reason = abortSignal.aborted
                    ? `intent call exceeded its ${deadlineMs}ms deadline`
                    : 'intent call failed at the generation boundary';

                logInfo('Intent analysis unavailable.', {
                    accepted: false,
                    reason,
                    requestId
                });

                return { ok: false, reason };
            }
        }
    };
}
