import type { IntentAnalysis } from '../intent/contracts';
import {
    ComposerResponseMetadata,
    GeneratedReading,
    ReadingFacet,
    ReadingRequest,
    ReadingResponse
} from './contracts';

const DISABLED_COMPOSER_METADATA: ComposerResponseMetadata = {
    composerMode: 'disabled'
};

const nonEmptyLines = (text: string): string[] =>
    text
        .split('\n')
        .map(line => line.trim())
        .filter(line => line.length > 0);

const readingIdFor = (
    request: ReadingRequest,
    mode: GeneratedReading['mode']
): string =>
    `${mode}-${request.spread}-${request.items.map(item => item.cardIndex).join('-')}`;

/**
 * Pairs the lines after the summary with the analysed facets by position, keeping only the
 * pairs the model actually answered. A facet with no line is dropped rather than padded: a
 * canned sentence under a concern the querent raised reads worse than no line at all.
 */
const facetsFrom = (
    intent: IntentAnalysis | undefined,
    positionLines: string[]
): ReadingFacet[] =>
    intent?.mode === 'faceted'
        ? intent.facets.flatMap((facet, index) => {
              const text = positionLines[index];

              return text === undefined
                  ? []
                  : [{ id: facet.id, label: facet.label, text }];
          })
        : [];

/**
 * `intentFallback` marks a reading the intent-aware path promised and did not deliver. It has
 * two causes, told apart by `intentMode`:
 *
 * - Classification failed, so the chain used today's prompt: `intentMode: 'guidance'`, no
 *   facet count. Told to this mapper, never derived — it also serves local mode and schema-1
 *   spreads, where a question can be present and no chain was ever attempted.
 * - Classification worked but the generation collapsed every line into one, so no facet
 *   survived: `intentMode: 'faceted'` with the analysed facet count. Derived here, because
 *   this mapper is the only place that knows how many lines survived.
 */
const intentMetadataFor = (
    intent: IntentAnalysis | undefined,
    mappedFacetCount: number,
    intentFallback?: true
) => {
    if (intent !== undefined) {
        const collapsed = intent.mode === 'faceted' && mappedFacetCount === 0;

        return {
            // The analysed count, not the mapped one: a dropped facet is still a concern
            // the querent raised, and the gap is what makes the drop measurable.
            intentFacetCount: intent.facets.length,
            ...(collapsed ? { intentFallback: true as const } : {}),
            intentMode: intent.mode
        };
    }

    return intentFallback === true
        ? { intentFallback: true as const, intentMode: 'guidance' as const }
        : {};
};

export function mapGeneratedReadingResponse(
    request: ReadingRequest,
    generated: GeneratedReading,
    composerMetadata: ComposerResponseMetadata = DISABLED_COMPOSER_METADATA,
    intent?: IntentAnalysis,
    intentFallback?: true
): ReadingResponse {
    const lines = nonEmptyLines(generated.text);
    const [summary = '', ...positionLines] = lines;
    // Facets only reshape a single-card reading; every other spread's lines belong to cards.
    const facets =
        request.items.length === 1 ? facetsFrom(intent, positionLines) : [];
    const facetTexts = facets.map(facet => facet.text).join('\n\n');

    return {
        readingId: readingIdFor(request, generated.mode),
        spread: request.spread,
        summary,
        ...(facets.length === 0 ? {} : { facets }),
        positions: request.items.map((item, index) => ({
            cardIndex: item.cardIndex,
            cardName: item.cardName,
            position: item.position,
            reversed: item.reversed,
            text:
                (facets.length === 0 ? positionLines[index] : facetTexts) ??
                `${item.cardName} ${item.reversed ? 'reversed' : 'upright'} in ${
                    item.position
                }.`
        })),
        citations: generated.citations,
        metadata: {
            ...composerMetadata,
            itemCount: request.items.length,
            mode: generated.mode,
            ...(generated.modelId ? { modelId: generated.modelId } : {}),
            ...intentMetadataFor(intent, facets.length, intentFallback)
        }
    };
}
