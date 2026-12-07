import { describe, expect, it } from 'vitest';
import type { IntentAnalysis } from '../intent/contracts';
import { mapGeneratedReadingResponse } from './response-mapper';

describe('mapGeneratedReadingResponse', () => {
    it('maps generated text, citations, and request items into the API response shape', () => {
        const response = mapGeneratedReadingResponse(
            {
                spread: 'celtic_cross',
                items: [
                    {
                        cardIndex: 0,
                        cardName: 'Fool',
                        position: 'situation',
                        reversed: false
                    },
                    {
                        cardIndex: 1,
                        cardName: 'The Magician',
                        position: 'challenge',
                        reversed: true
                    }
                ],
                question: 'What energy should I pay attention to?'
            },
            {
                text: [
                    'The reading asks you to notice beginnings and agency.',
                    '',
                    'Situation: The Fool opens a fresh path.',
                    'Challenge: The Magician reversed asks you to use skill honestly.'
                ].join('\n'),
                citations: [
                    {
                        sourceId: 'card-fool-celtic-cross-situation-upright',
                        text: 'A new opening is available.',
                        metadata: {
                            cardName: 'Fool',
                            orientation: 'upright',
                            position: 'situation',
                            spread: 'celtic_cross'
                        }
                    }
                ],
                mode: 'local',
                modelId: 'placeholder-local-model'
            }
        );

        expect(response).toEqual({
            readingId: 'local-celtic_cross-0-1',
            spread: 'celtic_cross',
            summary: 'The reading asks you to notice beginnings and agency.',
            positions: [
                {
                    cardIndex: 0,
                    cardName: 'Fool',
                    position: 'situation',
                    reversed: false,
                    text: 'Situation: The Fool opens a fresh path.'
                },
                {
                    cardIndex: 1,
                    cardName: 'The Magician',
                    position: 'challenge',
                    reversed: true,
                    text: 'Challenge: The Magician reversed asks you to use skill honestly.'
                }
            ],
            citations: [
                {
                    sourceId: 'card-fool-celtic-cross-situation-upright',
                    text: 'A new opening is available.',
                    metadata: {
                        cardName: 'Fool',
                        orientation: 'upright',
                        position: 'situation',
                        spread: 'celtic_cross'
                    }
                }
            ],
            metadata: {
                composerMode: 'disabled',
                itemCount: 2,
                mode: 'local',
                modelId: 'placeholder-local-model'
            }
        });
    });

    it('labels Bedrock responses and IDs from the generated mode', () => {
        const response = mapGeneratedReadingResponse(
            {
                items: [
                    {
                        cardIndex: 0,
                        cardName: 'The Star',
                        position: 'guidance',
                        reversed: false
                    }
                ],
                spread: 'single_card'
            },
            {
                citations: [],
                mode: 'bedrock',
                modelId:
                    'arn:aws:bedrock:us-east-2:123456789012:application-inference-profile/profile-id',
                text: [
                    'Trust the wider pattern.',
                    'guidance: The Star restores perspective.'
                ].join('\n')
            }
        );

        expect(response.readingId).toBe('bedrock-single_card-0');
        expect(response.metadata).toEqual({
            composerMode: 'disabled',
            itemCount: 1,
            mode: 'bedrock',
            modelId:
                'arn:aws:bedrock:us-east-2:123456789012:application-inference-profile/profile-id'
        });
    });

    it('adds only aggregate enabled composer metadata', () => {
        const response = mapGeneratedReadingResponse(
            {
                items: [
                    {
                        cardIndex: 42,
                        cardName: 'Invented Card',
                        position: 'focus',
                        reversed: false
                    }
                ],
                spread: 'single_card'
            },
            {
                citations: [],
                mode: 'bedrock',
                text: 'Summary.\nInterpretation.'
            },
            {
                composerMode: 'enabled',
                corpusVersion: 'a'.repeat(64),
                namedPairCount: 2,
                wholeSpreadCount: 1
            }
        );

        expect(response.metadata).toEqual({
            composerMode: 'enabled',
            corpusVersion: 'a'.repeat(64),
            itemCount: 1,
            mode: 'bedrock',
            namedPairCount: 2,
            wholeSpreadCount: 1
        });
        expect(JSON.stringify(response.metadata)).not.toMatch(
            /prompt|theme|fact|support|sourceId|ruleId|cardName/
        );
    });
    const facetsOf = (count: number): IntentAnalysis['facets'] =>
        Array.from({ length: count }, (_unused, index) => ({
            concern: `Concern number ${index + 1}.`,
            id: `facet-${index + 1}`,
            label: `Label ${index + 1}`
        }));

    const facetedIntent = (count: number): IntentAnalysis => ({
        domains: ['work'],
        facets: facetsOf(count),
        mode: 'faceted',
        schemaVersion: 1,
        timeHorizon: 'near-term'
    });

    const singleCardRequest = {
        items: [
            {
                cardIndex: 7,
                cardName: 'The Tower',
                position: 'guidance',
                reversed: false
            }
        ],
        question: 'Will I lose my job, and how long until the next one?',
        spread: 'single_card'
    };

    const facetedReading = (lines: string[], intent: IntentAnalysis) =>
        mapGeneratedReadingResponse(
            singleCardRequest,
            { citations: [], mode: 'bedrock', text: lines.join('\n') },
            undefined,
            intent
        );

    it('maps one facet per line after the summary, in order', () => {
        const response = facetedReading(
            ['Overall summary.', 'First concern answered.', 'Second concern answered.'],
            facetedIntent(2)
        );

        expect(response.summary).toBe('Overall summary.');
        expect(response.facets).toEqual([
            { id: 'facet-1', label: 'Label 1', text: 'First concern answered.' },
            { id: 'facet-2', label: 'Label 2', text: 'Second concern answered.' }
        ]);
        expect(response.metadata.intentMode).toBe('faceted');
        expect(response.metadata.intentFacetCount).toBe(2);
    });

    it('sets positions[0].text to the facet texts joined', () => {
        const response = facetedReading(
            ['Overall summary.', 'First concern answered.', 'Second concern answered.'],
            facetedIntent(2)
        );

        expect(response.positions).toHaveLength(1);
        expect(response.positions[0]?.text).toBe(
            'First concern answered.\n\nSecond concern answered.'
        );
    });

    it('drops facets with no corresponding line and keeps intentFacetCount', () => {
        const response = facetedReading(
            ['Overall summary.', 'One.', 'Two.', 'Three.'],
            facetedIntent(4)
        );

        expect(response.facets?.map(facet => facet.id)).toEqual([
            'facet-1',
            'facet-2',
            'facet-3'
        ]);
        expect(response.metadata.intentFacetCount).toBe(4);
        expect(JSON.stringify(response)).not.toContain('The Tower upright in guidance.');
    });

    it('omits facets entirely when no line survives and pads positions[0].text as today', () => {
        const response = facetedReading(['Overall summary.'], facetedIntent(2));

        expect(response.facets).toBeUndefined();
        expect(response.positions[0]?.text).toBe('The Tower upright in guidance.');
        expect(response.metadata.intentFacetCount).toBe(2);
    });

    it('marks a collapsed faceted generation as a fallback', () => {
        // Observed live: the model answered every concern in one paragraph, so no line
        // survived. Classification worked, generation did not honour the shape, and without
        // this flag the degraded reading is indistinguishable from a healthy one.
        const response = facetedReading(['One paragraph holding everything.'], facetedIntent(3));

        expect(response.metadata.intentFallback).toBe(true);
        expect(response.metadata.intentMode).toBe('faceted');
        expect(response.metadata.intentFacetCount).toBe(3);
    });

    it('does not mark a partially mapped faceted generation as a fallback', () => {
        const response = facetedReading(
            ['Overall summary.', 'One.', 'Two.'],
            facetedIntent(4)
        );

        expect(response.facets).toHaveLength(2);
        expect(response.metadata.intentFallback).toBeUndefined();
    });

    it('ignores surplus lines beyond the facet count', () => {
        const response = facetedReading(
            ['Overall summary.', 'One.', 'Two.', 'Surplus the model added.'],
            facetedIntent(2)
        );

        expect(response.facets).toHaveLength(2);
        expect(response.positions[0]?.text).toBe('One.\n\nTwo.');
        expect(JSON.stringify(response)).not.toContain('Surplus the model added.');
    });

    it('sets intentMode and intentFacetCount for a guidance intent', () => {
        const response = facetedReading(['Summary.', 'Interpretation.'], {
            domains: ['purpose'],
            facets: [],
            mode: 'guidance',
            schemaVersion: 1,
            timeHorizon: 'unspecified'
        });

        expect(response.facets).toBeUndefined();
        expect(response.positions[0]?.text).toBe('Interpretation.');
        expect(response.metadata.intentMode).toBe('guidance');
        expect(response.metadata.intentFacetCount).toBe(0);
    });

    it('sets intentMode to wildcard for a wildcard intent', () => {
        const response = facetedReading(['Summary.', 'Unseen influences.'], {
            domains: ['hidden-knowledge'],
            facets: [],
            mode: 'wildcard',
            schemaVersion: 1,
            timeHorizon: 'unspecified'
        });

        expect(response.facets).toBeUndefined();
        expect(response.positions[0]?.text).toBe('Unseen influences.');
        expect(response.metadata.intentMode).toBe('wildcard');
    });

    it('omits every intent metadata field when no intent is supplied', () => {
        const response = mapGeneratedReadingResponse(singleCardRequest, {
            citations: [],
            mode: 'bedrock',
            text: 'Summary.\nInterpretation.'
        });

        expect(response.facets).toBeUndefined();
        expect(Object.keys(response.metadata).sort()).toEqual([
            'composerMode',
            'itemCount',
            'mode'
        ]);
    });

    it('is unchanged for celtic cross and multi-item requests', () => {
        // A faceted intent must not reshape a spread whose lines already belong to cards.
        const multiItemRequest = {
            items: [
                {
                    cardIndex: 0,
                    cardName: 'Fool',
                    position: 'situation',
                    reversed: false
                },
                {
                    cardIndex: 1,
                    cardName: 'The Magician',
                    position: 'challenge',
                    reversed: true
                }
            ],
            spread: 'celtic_cross'
        };
        const generated = {
            citations: [],
            mode: 'bedrock' as const,
            text: 'Summary.\nSituation line.\nChallenge line.'
        };

        const withIntent = mapGeneratedReadingResponse(
            multiItemRequest,
            generated,
            undefined,
            facetedIntent(2)
        );
        const withoutIntent = mapGeneratedReadingResponse(multiItemRequest, generated);

        expect(withIntent.facets).toBeUndefined();
        expect(withIntent.positions).toEqual(withoutIntent.positions);
        expect(withIntent.summary).toBe(withoutIntent.summary);
    });
    it('reports a fallback as a guidance reading that was not classified', () => {
        // The mapper cannot derive this: it also serves local mode and Celtic Cross, where a
        // question is present and no chain was ever attempted.
        const response = mapGeneratedReadingResponse(
            singleCardRequest,
            { citations: [], mode: 'bedrock', text: 'Summary.\nInterpretation.' },
            undefined,
            undefined,
            true
        );

        expect(response.facets).toBeUndefined();
        expect(response.metadata.intentMode).toBe('guidance');
        expect(response.metadata.intentFallback).toBe(true);
        expect(response.metadata.intentFacetCount).toBeUndefined();
    });
});
