import { describe, expect, it } from 'vitest';
import {
    MAX_FACET_CONCERN_CHARACTERS,
    MAX_FACET_LABEL_CHARACTERS,
    MAX_INTENT_FACETS
} from './constants';
import { validateIntentAnalysis } from './intent-validator';

const facetedOutput = {
    domains: ['work', 'money'],
    facets: [
        { concern: 'The querent fears losing their job.', label: 'Job loss' },
        { concern: 'The querent wonders how long a search will take.', label: 'Time to rehire' }
    ],
    mode: 'faceted',
    timeHorizon: 'near-term'
};

const guidanceOutput = {
    domains: ['purpose'],
    facets: [],
    mode: 'guidance',
    timeHorizon: 'unspecified'
};

const serialize = (value: unknown): string => JSON.stringify(value);

const expectRejection = (modelText: string): string => {
    const result = validateIntentAnalysis(modelText);

    expect(result.ok).toBe(false);
    if (result.ok) {
        throw new Error('Expected a rejection.');
    }

    expect(result.reason.length).toBeGreaterThan(0);

    return result.reason;
};

const wildcardOutput = {
    domains: [],
    facets: [],
    mode: 'wildcard',
    timeHorizon: 'unspecified'
};

describe('validateIntentAnalysis', () => {
    it('accepts a faceted analysis and assigns facet ids from array order', () => {
        const result = validateIntentAnalysis(serialize(facetedOutput));

        expect(result).toEqual({
            ok: true,
            value: {
                domains: ['work', 'money'],
                facets: [
                    {
                        concern: 'The querent fears losing their job.',
                        id: 'facet-1',
                        label: 'Job loss'
                    },
                    {
                        concern: 'The querent wonders how long a search will take.',
                        id: 'facet-2',
                        label: 'Time to rehire'
                    }
                ],
                mode: 'faceted',
                schemaVersion: 1,
                timeHorizon: 'near-term'
            }
        });
    });

    it('accepts a guidance analysis with no facets', () => {
        const result = validateIntentAnalysis(serialize(guidanceOutput));

        expect(result).toEqual({
            ok: true,
            value: {
                domains: ['purpose'],
                facets: [],
                mode: 'guidance',
                schemaVersion: 1,
                timeHorizon: 'unspecified'
            }
        });
    });

    it('accepts a wildcard analysis and derives the hidden-knowledge domain', () => {
        const result = validateIntentAnalysis(serialize(wildcardOutput));

        expect(result).toEqual({
            ok: true,
            value: {
                domains: ['hidden-knowledge'],
                facets: [],
                mode: 'wildcard',
                schemaVersion: 1,
                timeHorizon: 'unspecified'
            }
        });
    });

    it('replaces model-supplied domains in wildcard mode', () => {
        // The domain follows from the mode by rule, so it is not the model's to get wrong.
        const result = validateIntentAnalysis(
            serialize({ ...wildcardOutput, domains: ['work', 'money'] })
        );

        expect(result.ok).toBe(true);
        if (!result.ok) {
            return;
        }

        expect(result.value.domains).toEqual(['hidden-knowledge']);
    });

    it('does not derive a domain for guidance or faceted modes', () => {
        const guidance = validateIntentAnalysis(serialize(guidanceOutput));
        const faceted = validateIntentAnalysis(serialize(facetedOutput));

        expect(guidance.ok && guidance.value.domains).toEqual(['purpose']);
        expect(faceted.ok && faceted.value.domains).toEqual(['work', 'money']);
    });

    it('allows hidden-knowledge as an ordinary domain outside wildcard mode', () => {
        const result = validateIntentAnalysis(
            serialize({ ...guidanceOutput, domains: ['hidden-knowledge'] })
        );

        expect(result.ok).toBe(true);
    });

    it('rejects wildcard mode with a non-empty facets array', () => {
        expectRejection(
            serialize({ ...wildcardOutput, facets: facetedOutput.facets })
        );
    });

    it('accepts an empty domains array', () => {
        const result = validateIntentAnalysis(
            serialize({ ...guidanceOutput, domains: [] })
        );

        expect(result.ok).toBe(true);
    });

    it('trims surrounding whitespace before parsing', () => {
        const result = validateIntentAnalysis(`\n  ${serialize(guidanceOutput)}  \n`);

        expect(result.ok).toBe(true);
    });

    it('ignores any id the model supplied', () => {
        const result = validateIntentAnalysis(
            serialize({
                ...facetedOutput,
                facets: facetedOutput.facets.map(facet => ({
                    ...facet,
                    id: 'model-supplied-id'
                }))
            })
        );

        expect(result.ok).toBe(true);
        if (!result.ok) {
            return;
        }

        expect(result.value.facets.map(facet => facet.id)).toEqual([
            'facet-1',
            'facet-2'
        ]);
    });

    it('rejects text that is not JSON', () => {
        expectRejection('I think the querent is worried about work.');
    });

    it('rejects JSON wrapped in prose or markdown fences', () => {
        expectRejection(
            ['Here is the analysis:', '```json', serialize(facetedOutput), '```'].join(
                '\n'
            )
        );
    });

    it('rejects a JSON array', () => {
        expectRejection(serialize([facetedOutput]));
    });

    it('rejects an unknown mode', () => {
        expectRejection(serialize({ ...guidanceOutput, mode: 'other' }));
    });

    it('rejects faceted mode with an empty facets array', () => {
        expectRejection(serialize({ ...facetedOutput, facets: [] }));
    });

    it('rejects guidance mode with a non-empty facets array', () => {
        expectRejection(
            serialize({ ...guidanceOutput, facets: facetedOutput.facets })
        );
    });

    it('rejects more than MAX_INTENT_FACETS facets', () => {
        expectRejection(
            serialize({
                ...facetedOutput,
                facets: Array.from(
                    { length: MAX_INTENT_FACETS + 1 },
                    (_unused, index) => ({
                        concern: `Concern ${index}.`,
                        label: `Facet ${index}`
                    })
                )
            })
        );
    });

    it('accepts exactly MAX_INTENT_FACETS facets', () => {
        const result = validateIntentAnalysis(
            serialize({
                ...facetedOutput,
                facets: Array.from(
                    { length: MAX_INTENT_FACETS },
                    (_unused, index) => ({
                        concern: `Concern ${index}.`,
                        label: `Facet ${index}`
                    })
                )
            })
        );

        expect(result.ok).toBe(true);
    });

    it('rejects a whitespace-only facet label', () => {
        expectRejection(
            serialize({
                ...facetedOutput,
                facets: [{ concern: 'A real concern.', label: '   ' }]
            })
        );
    });

    it('rejects a blank facet concern', () => {
        expectRejection(
            serialize({
                ...facetedOutput,
                facets: [{ concern: '', label: 'Job loss' }]
            })
        );
    });

    it('rejects a facet that is not an object', () => {
        expectRejection(serialize({ ...facetedOutput, facets: ['Job loss'] }));
    });

    it('rejects an unknown domain value', () => {
        expectRejection(
            serialize({ ...guidanceOutput, domains: ['astrology'] })
        );
    });

    it('rejects a duplicate domain value', () => {
        expectRejection(
            serialize({ ...guidanceOutput, domains: ['work', 'work'] })
        );
    });

    it('rejects an unknown timeHorizon value', () => {
        expectRejection(
            serialize({ ...guidanceOutput, timeHorizon: 'eventually' })
        );
    });

    it('rejects a missing timeHorizon', () => {
        const { timeHorizon: _unused, ...withoutHorizon } = guidanceOutput;

        expectRejection(serialize(withoutHorizon));
    });

    it('rejects unexpected top-level keys', () => {
        expectRejection(
            serialize({ ...guidanceOutput, advice: 'Trust the cards.' })
        );
    });

    it('never echoes model-supplied text in a rejection reason', () => {
        // Reasons are logged by the analyzer, and logs are aggregate-only. A model can
        // choose its own key names, so an interpolated key name is a path for question
        // text to reach CloudWatch.
        const reason = expectRejection(
            serialize({
                ...guidanceOutput,
                'private-question-marker': 'leaked'
            })
        );

        expect(reason).not.toContain('private-question-marker');
    });

    it('accepts a label and concern at exactly their caps', () => {
        const result = validateIntentAnalysis(
            serialize({
                ...facetedOutput,
                facets: [
                    {
                        concern: 'c'.repeat(MAX_FACET_CONCERN_CHARACTERS),
                        label: 'l'.repeat(MAX_FACET_LABEL_CHARACTERS)
                    }
                ]
            })
        );

        expect(result.ok).toBe(true);
    });

    it('rejects a label longer than a short noun phrase', () => {
        // `label` is published to the client as `facets[].label` and the response contract
        // calls it a short noun phrase. Nothing downstream re-checks it, so a paragraph
        // returned as a label would reach the querent's screen as one.
        const reason = expectRejection(
            serialize({
                ...facetedOutput,
                facets: [
                    {
                        concern: 'The querent fears losing their job.',
                        label: `private-label-marker ${'l'.repeat(
                            MAX_FACET_LABEL_CHARACTERS
                        )}`
                    }
                ]
            })
        );

        expect(reason).toContain('label');
        expect(reason).not.toContain('private-label-marker');
    });

    it('rejects a concern longer than its cap', () => {
        const reason = expectRejection(
            serialize({
                ...facetedOutput,
                facets: [
                    {
                        concern: `private-concern-marker ${'c'.repeat(
                            MAX_FACET_CONCERN_CHARACTERS
                        )}`,
                        label: 'Job loss'
                    }
                ]
            })
        );

        expect(reason).toContain('concern');
        expect(reason).not.toContain('private-concern-marker');
    });
});
