import { describe, expect, it, vi } from 'vitest';
import { composeReadingContext } from '../composer/compose-reading';
import {
    sanitizedComposerBundleV2,
    sanitizedSingleCardRequest
} from '../composer/test-fixture';
import type { IntentAnalysisOutcome } from '../intent/intent-analyzer';
import type { GeneratedReading } from '../readings/contracts';
import {
    GENERATION_TEMPERATURE,
    MAX_FACETED_GENERATION_TOKENS
} from './constants';
import { createDeterministicSingleCardGenerator } from './deterministic-single-card-generator';
import type { ConverseCallOptions, GenerationPrompt } from './explicit-rag-types';

const generatedReading: GeneratedReading = {
    citations: [],
    mode: 'bedrock',
    modelId: 'test-model',
    text: 'Summary line.\nFirst concern.\nSecond concern.'
};

const generationTrace = {
    durationMs: 20,
    modelId: 'test-model',
    outputCharacterCount: generatedReading.text.length,
    stopReason: 'end_turn'
};

const facetedAnalysis = {
    domains: ['work' as const, 'money' as const],
    facets: [
        {
            concern: 'The querent fears their position will end.',
            id: 'facet-1',
            label: 'private-facet-label-marker'
        },
        {
            concern: 'The querent wants to know how long a search will take.',
            id: 'facet-2',
            label: 'Time to rehire'
        }
    ],
    mode: 'faceted' as const,
    schemaVersion: 1 as const,
    timeHorizon: 'near-term' as const
};

const guidanceAnalysis = {
    domains: ['purpose' as const],
    facets: [],
    mode: 'guidance' as const,
    schemaVersion: 1 as const,
    timeHorizon: 'unspecified' as const
};

const QUESTION = 'private-question-marker: will I lose my job, and when next?';

type ConverseCall = {
    options?: ConverseCallOptions;
    prompt: GenerationPrompt;
    requestId?: string;
};

const harnessFor = (
    outcome: IntentAnalysisOutcome | undefined,
    question?: string
) => {
    const analyze = vi.fn(async () =>
        outcome ?? { ok: false as const, reason: 'unused' }
    );
    const converseCalls: ConverseCall[] = [];
    const logs: Array<{ context?: unknown; message: string }> = [];
    const request = {
        ...structuredClone(sanitizedSingleCardRequest),
        ...(question === undefined ? {} : { question })
    };
    const generator = createDeterministicSingleCardGenerator({
        analyzer: { analyze },
        converse: {
            generate: async (prompt, requestId, options) => {
                converseCalls.push({ options, prompt, requestId });

                return { generated: generatedReading, trace: generationTrace };
            }
        },
        logInfo: (message, context) => logs.push({ context, message })
    });

    return {
        analyze,
        converseCalls,
        generate: () =>
            generator.generateReading({
                context: composeReadingContext(request, sanitizedComposerBundleV2),
                request,
                requestId: 'request-123'
            }),
        logs
    };
};

describe('createDeterministicSingleCardGenerator', () => {
    it('skips the intent call entirely when the request has no question', async () => {
        const harness = harnessFor(undefined);

        const result = await harness.generate();

        expect(harness.analyze).not.toHaveBeenCalled();
        expect(result.intent).toBeUndefined();
        expect(result.intentFallback).toBeUndefined();
        expect(harness.converseCalls[0]?.prompt.user).not.toContain('<intent>');
    });

    it('skips the intent call when the question is only whitespace', async () => {
        const harness = harnessFor(undefined, '   \n\t ');

        const result = await harness.generate();

        expect(harness.analyze).not.toHaveBeenCalled();
        expect(result.intent).toBeUndefined();
        expect(result.intentFallback).toBeUndefined();
    });

    it('analyzes, then generates with the faceted prompt and faceted token cap', async () => {
        const harness = harnessFor(
            { analysis: facetedAnalysis, ok: true },
            QUESTION
        );

        const result = await harness.generate();

        expect(harness.analyze).toHaveBeenCalledWith(QUESTION, 'request-123');
        expect(harness.converseCalls).toHaveLength(1);
        expect(harness.converseCalls[0]?.prompt.user).toContain(
            '<question id="facet-1">'
        );
        expect(harness.converseCalls[0]?.options?.inference).toEqual({
            maxTokens: MAX_FACETED_GENERATION_TOKENS,
            temperature: GENERATION_TEMPERATURE
        });
        expect(result.intent).toEqual(facetedAnalysis);
        expect(result.intentFallback).toBeUndefined();
        expect(result.trace).toEqual({
            generation: generationTrace,
            mode: 'deterministic',
            prompt: harness.converseCalls[0]?.prompt
        });
    });

    it('trims the question before analyzing it', async () => {
        const harness = harnessFor(
            { analysis: guidanceAnalysis, ok: true },
            `  ${QUESTION}  `
        );

        await harness.generate();

        expect(harness.analyze).toHaveBeenCalledWith(QUESTION, 'request-123');
    });

    it('generates with the deterministic prompt for a guidance intent', async () => {
        const harness = harnessFor(
            { analysis: guidanceAnalysis, ok: true },
            QUESTION
        );

        const result = await harness.generate();

        expect(harness.converseCalls[0]?.prompt.user).not.toContain('<intent>');
        expect(harness.converseCalls[0]?.prompt.system).toContain(
            'Return exactly two non-empty lines with no headings, labels, bullets, or metadata.'
        );
        // Default inference: a two-line reading needs no raised cap.
        expect(harness.converseCalls[0]?.options).toBeUndefined();
        expect(result.intent).toEqual(guidanceAnalysis);
        expect(result.intentFallback).toBeUndefined();
    });

    it('falls back to the deterministic prompt when the analyzer rejects the output', async () => {
        const harness = harnessFor(
            { ok: false, reason: 'an unexpected key' },
            QUESTION
        );

        const result = await harness.generate();

        expect(harness.converseCalls).toHaveLength(1);
        expect(harness.converseCalls[0]?.prompt.user).not.toContain('<intent>');
        expect(harness.converseCalls[0]?.options).toBeUndefined();
        expect(result.intent).toBeUndefined();
        expect(result.intentFallback).toBe(true);
    });

    it('falls back when the analyzer times out', async () => {
        const harness = harnessFor(
            { ok: false, reason: 'intent call exceeded its 4000ms deadline' },
            QUESTION
        );

        const result = await harness.generate();

        expect(result.intent).toBeUndefined();
        expect(result.intentFallback).toBe(true);
        expect(harness.converseCalls[0]?.prompt.system).toContain(
            'Return exactly two non-empty lines with no headings, labels, bullets, or metadata.'
        );
    });

    it('generates with the wildcard prompt for a wildcard intent', async () => {
        const harness = harnessFor(
            {
                analysis: {
                    domains: ['hidden-knowledge'],
                    facets: [],
                    mode: 'wildcard',
                    schemaVersion: 1,
                    timeHorizon: 'unspecified'
                },
                ok: true
            },
            'asdkjh'
        );

        const result = await harness.generate();

        expect(harness.converseCalls[0]?.prompt.system).toContain(
            'Never remark on the question itself.'
        );
        expect(harness.converseCalls[0]?.options).toBeUndefined();
        expect(result.intent?.mode).toBe('wildcard');
    });

    it('makes exactly one generation call in every case', async () => {
        for (const outcome of [
            undefined,
            { analysis: facetedAnalysis, ok: true } as const,
            { analysis: guidanceAnalysis, ok: true } as const,
            { ok: false, reason: 'rejected' } as const
        ]) {
            const harness = harnessFor(outcome, QUESTION);

            await harness.generate();

            expect(harness.converseCalls).toHaveLength(1);
        }
    });

    it('logs aggregate intent fields only, never question or facet text', async () => {
        const harness = harnessFor(
            { analysis: facetedAnalysis, ok: true },
            QUESTION
        );

        await harness.generate();

        expect(harness.logs).toEqual([
            {
                context: {
                    intentFacetCount: 2,
                    intentMode: 'faceted',
                    requestId: 'request-123'
                },
                message: 'Deterministic single-card generation completed.'
            }
        ]);
        expect(JSON.stringify(harness.logs)).not.toMatch(
            /private-question-marker|private-facet-label-marker|Time to rehire/
        );
    });

    it('logs the fallback without a mode or facet count', async () => {
        const harness = harnessFor({ ok: false, reason: 'rejected' }, QUESTION);

        await harness.generate();

        expect(harness.logs).toEqual([
            {
                context: {
                    intentFallback: true,
                    requestId: 'request-123'
                },
                message: 'Deterministic single-card generation completed.'
            }
        ]);
    });
});
