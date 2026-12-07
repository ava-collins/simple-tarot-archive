import { describe, expect, it } from 'vitest';
import { MAX_INTENT_FACETS } from './constants';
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
});
