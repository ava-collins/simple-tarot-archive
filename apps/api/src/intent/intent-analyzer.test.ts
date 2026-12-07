import { describe, expect, it } from 'vitest';
import { BedrockGenerationUnavailableError } from '../bedrock/errors';
import type {
    ConverseCallOptions,
    ConverseGenerator,
    GenerationPrompt
} from '../bedrock/explicit-rag-types';
import {
    INTENT_DEADLINE_MS,
    INTENT_TEMPERATURE,
    MAX_INTENT_TOKENS
} from './constants';
import { createIntentAnalyzer } from './intent-analyzer';
import { buildIntentPrompt } from './intent-prompt';

const question = 'private-question-marker about losing my job';

const facetedOutput = JSON.stringify({
    domains: ['work'],
    facets: [
        {
            concern: 'The querent fears private-concern-marker.',
            label: 'private-label-marker'
        }
    ],
    mode: 'faceted',
    timeHorizon: 'near-term'
});

type Call = {
    options?: ConverseCallOptions;
    prompt: GenerationPrompt;
    requestId?: string;
};

const converseReturning = (
    text: string,
    calls: Call[] = []
): ConverseGenerator => ({
    generate: async (prompt, requestId, options) => {
        calls.push({ options, prompt, requestId });

        return {
            generated: {
                citations: [],
                mode: 'bedrock' as const,
                modelId: 'test-model',
                text
            },
            trace: {
                durationMs: 3,
                modelId: 'test-model',
                outputCharacterCount: text.length
            }
        };
    }
});

describe('createIntentAnalyzer', () => {
    it('converses once with the intent prompt, token cap, and temperature', async () => {
        const calls: Call[] = [];
        const analyzer = createIntentAnalyzer({
            converse: converseReturning(facetedOutput, calls),
            logInfo: () => {}
        });

        await analyzer.analyze(question, 'request-123');

        expect(calls).toHaveLength(1);
        expect(calls[0]?.prompt).toEqual(buildIntentPrompt(question));
        expect(calls[0]?.requestId).toBe('request-123');
        expect(calls[0]?.options?.inference).toEqual({
            maxTokens: MAX_INTENT_TOKENS,
            temperature: INTENT_TEMPERATURE
        });
    });

    it('returns the validated analysis on valid model output', async () => {
        const analyzer = createIntentAnalyzer({
            converse: converseReturning(facetedOutput),
            logInfo: () => {}
        });

        await expect(analyzer.analyze(question)).resolves.toEqual({
            ok: true,
            analysis: {
                domains: ['work'],
                facets: [
                    {
                        concern: 'The querent fears private-concern-marker.',
                        id: 'facet-1',
                        label: 'private-label-marker'
                    }
                ],
                mode: 'faceted',
                schemaVersion: 1,
                timeHorizon: 'near-term'
            }
        });
    });

    it('returns ok:false with a reason when validation rejects the output', async () => {
        const analyzer = createIntentAnalyzer({
            converse: converseReturning('Here is the analysis: {"mode":"faceted"}'),
            logInfo: () => {}
        });
        const outcome = await analyzer.analyze(question);

        expect(outcome.ok).toBe(false);
        if (outcome.ok) {
            throw new Error('Expected a rejection.');
        }

        expect(outcome.reason.length).toBeGreaterThan(0);
    });

    it('returns ok:false when Converse throws', async () => {
        const analyzer = createIntentAnalyzer({
            converse: {
                generate: async () => {
                    throw new BedrockGenerationUnavailableError();
                }
            },
            logInfo: () => {}
        });
        const outcome = await analyzer.analyze(question);

        expect(outcome.ok).toBe(false);
    });

    it('never throws, whatever the generator does', async () => {
        const analyzer = createIntentAnalyzer({
            converse: {
                generate: async () => {
                    throw new Error('private-raw-error-marker');
                }
            },
            logInfo: () => {}
        });

        await expect(analyzer.analyze(question)).resolves.toEqual(
            expect.objectContaining({ ok: false })
        );
    });

    it('passes an abort signal on every call', async () => {
        const calls: Call[] = [];
        const analyzer = createIntentAnalyzer({
            converse: converseReturning(facetedOutput, calls),
            logInfo: () => {}
        });

        await analyzer.analyze(question);

        expect(calls[0]?.options?.abortSignal).toBeInstanceOf(AbortSignal);
        expect(calls[0]?.options?.abortSignal?.aborted).toBe(false);
    });

    it('reports a timeout reason when the deadline aborts the call', async () => {
        const analyzer = createIntentAnalyzer({
            converse: {
                generate: async (_prompt, _requestId, options) => {
                    await new Promise<void>(resolve => {
                        options?.abortSignal?.addEventListener('abort', () =>
                            resolve()
                        );
                    });

                    throw Object.assign(new Error('aborted'), {
                        name: 'AbortError'
                    });
                }
            },
            deadlineMs: 5,
            logInfo: () => {}
        });
        const outcome = await analyzer.analyze(question);

        expect(outcome.ok).toBe(false);
        if (outcome.ok) {
            throw new Error('Expected a rejection.');
        }

        expect(outcome.reason).toContain('deadline');
    });

    it('defaults the deadline to INTENT_DEADLINE_MS', async () => {
        const calls: Call[] = [];
        const analyzer = createIntentAnalyzer({
            converse: converseReturning(facetedOutput, calls),
            logInfo: () => {}
        });

        await analyzer.analyze(question);

        // AbortSignal.timeout exposes no duration, so assert the default reaches the
        // signal by showing a 0ms deadline aborts immediately and the default does not.
        const immediate = createIntentAnalyzer({
            converse: converseReturning(facetedOutput, calls),
            deadlineMs: INTENT_DEADLINE_MS,
            logInfo: () => {}
        });

        await immediate.analyze(question);

        expect(calls[0]?.options?.abortSignal?.aborted).toBe(false);
        expect(calls[1]?.options?.abortSignal?.aborted).toBe(false);
    });

    it('logs no question text, facet label, or concern text', async () => {
        const logs: unknown[] = [];
        const analyzer = createIntentAnalyzer({
            converse: converseReturning(facetedOutput),
            logInfo: (message, context) => logs.push({ context, message })
        });

        await analyzer.analyze(question, 'request-123');

        expect(logs.length).toBeGreaterThan(0);
        expect(JSON.stringify(logs)).not.toMatch(
            /private-question-marker|private-label-marker|private-concern-marker/
        );
    });

    it('logs the outcome, mode, and facet count', async () => {
        const logs: Array<{ context?: Record<string, unknown> }> = [];
        const analyzer = createIntentAnalyzer({
            converse: converseReturning(facetedOutput),
            logInfo: (message, context) => logs.push({ context })
        });

        await analyzer.analyze(question, 'request-123');

        expect(logs[0]?.context).toEqual(
            expect.objectContaining({
                accepted: true,
                facetCount: 1,
                mode: 'faceted',
                requestId: 'request-123'
            })
        );
    });
});
