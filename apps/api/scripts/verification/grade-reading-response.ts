import { INTENT_MODES } from '../../src/intent/constants';
import type { IntentMode } from '../../src/intent/contracts';
import type { ReadingFacet } from '../../src/readings/contracts';
import type { CardGrounding, Grade } from './contracts';

/** The fewest sentences the faceted prompt's two-to-three-sentence rule can be met with. */
const MINIMUM_FACET_SENTENCES = 2;

/** Shorter words carry no card meaning, and dropping them keeps the overlap honest. */
const MINIMUM_GROUNDING_WORD_LENGTH = 3;

/**
 * Words common enough to appear in any sentence about anything. Without them a keyword like
 * "new beginnings" would be satisfied by the word "new" alone, which every reading says.
 */
const GROUNDING_STOPWORDS = new Set([
    'and',
    'are',
    'but',
    'can',
    'for',
    'from',
    'has',
    'its',
    'may',
    'new',
    'not',
    'one',
    'our',
    'the',
    'this',
    'with',
    'you',
    'your'
]);

const groundingWords = (text: string): string[] =>
    (text.toLowerCase().match(/[a-z]+/g) ?? []).filter(
        word =>
            word.length >= MINIMUM_GROUNDING_WORD_LENGTH &&
            !GROUNDING_STOPWORDS.has(word)
    );

const sentenceCount = (text: string): number =>
    text.split(/[.!?]+/).filter(sentence => sentence.trim().length > 0).length;

/**
 * Judges whether each facet line did the work the faceted prompt asks of it: two to three
 * sentences, and at least one word the card itself supplied.
 *
 * Both conditions are the same failure seen from two sides. The measured defect was facet
 * lines that restated the querent's concern and attached a hedging clause — one sentence
 * long, with no card content in them at all — so a line that is too short and a line with no
 * card vocabulary are each evidence that the card was not consulted. They are told apart by
 * `detail`, because the fix for each is different.
 */
const groundingFailure = (
    facets: readonly ReadingFacet[],
    grounding: CardGrounding
): string | undefined => {
    const vocabulary = new Set(grounding.vocabulary.flatMap(groundingWords));

    for (const facet of facets) {
        if (sentenceCount(facet.text) < MINIMUM_FACET_SENTENCES) {
            return 'A facet line is shorter than the two sentences the prompt requires.';
        }
        if (
            vocabulary.size > 0 &&
            !groundingWords(facet.text).some(word => vocabulary.has(word))
        ) {
            return "A facet line shares no word with the card's own keywords or title.";
        }
    }

    return undefined;
};

const malformed = (detail: string): Grade => ({ signal: 'malformed', detail });

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const isNonEmptyString = (value: unknown): value is string =>
    typeof value === 'string' && value.length > 0;

const isIntentMode = (value: unknown): value is IntentMode =>
    INTENT_MODES.some((mode) => mode === value);

/**
 * Exported because the verdict record reproduces facet text and must copy only a list this
 * grader would accept. The two have to agree on what a complete facet is: were they to
 * drift, a list graded `malformed` here could still be written into the verdict file as
 * though it had arrived sound.
 */
export const isCompleteFacet = (value: unknown): value is ReadingFacet =>
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.label) &&
    isNonEmptyString(value.text);

/**
 * Judges one `POST /readings` body against the mode the case expected. Exactly one signal,
 * first match wins: malformed, then the response's own `intentFallback`, then routing drift,
 * then an ungrounded facet, then partial collapse. A fallback response is never also assessed
 * for drift, grounding, or collapse.
 *
 * Grounding is checked *before* partial collapse, which is the opposite of the order their
 * severities suggest. It is deliberate: on the runs of 2026-12-08 six or seven faceted
 * readings in ten collapsed partially, so grounding placed second would have been masked on
 * exactly the readings most in need of it, and grounding is the acceptance criterion while a
 * collapse is now a tolerated coverage signal.
 *
 * `grounding` is optional so an offline caller can grade structure without a card. Omitted,
 * no reading can earn `ungrounded-facet`.
 *
 * The well-formedness check covers only the fields graded here. It is not a second
 * `ReadingResponse` validator.
 */
export function gradeReadingResponse(
    body: unknown,
    expected: IntentMode,
    grounding?: CardGrounding
): Grade {
    if (!isRecord(body) || !isRecord(body.metadata)) {
        return malformed('The response body or its metadata is not an object.');
    }

    const { intentFacetCount, intentFallback, intentMode } = body.metadata;
    const { facets } = body;

    if (!isIntentMode(intentMode)) {
        return malformed('The response intent mode is missing or unknown.');
    }

    if (
        intentFacetCount !== undefined &&
        !(Number.isInteger(intentFacetCount) && (intentFacetCount as number) >= 0)
    ) {
        return malformed('The response intent facet count is not a non-negative integer.');
    }

    if (intentFallback !== undefined && intentFallback !== true) {
        return malformed('The response intent fallback flag is present and not true.');
    }

    if (facets !== undefined) {
        if (!Array.isArray(facets) || !facets.every(isCompleteFacet)) {
            return malformed('The response facets are not a list of complete facets.');
        }

        if (intentFacetCount === undefined) {
            return malformed('The response has facets and no intent facet count.');
        }

        if (facets.length > (intentFacetCount as number)) {
            return malformed('The response has more facets than were analysed.');
        }
    }

    // Every entry already passed `isCompleteFacet` above, so this re-filter narrows the type
    // without changing the count the signals below are judged on.
    const mappedFacets: ReadingFacet[] = Array.isArray(facets)
        ? facets.filter(isCompleteFacet)
        : [];
    const mappedFacetCount = mappedFacets.length;

    if (intentMode === 'faceted' && mappedFacetCount === 0 && intentFallback !== true) {
        return malformed('The response is faceted with no facets and no fallback flag.');
    }

    if (intentFallback === true) {
        return intentMode === 'faceted'
            ? {
                  signal: 'full-collapse',
                  detail: 'The faceted reading collapsed to a single paragraph.'
              }
            : intentMode === 'guidance'
              ? {
                    signal: 'fail-open',
                    detail: 'The intent classification failed open to guidance.'
                }
              : malformed('The response has a fallback flag with a wildcard intent mode.');
    }

    if (intentMode !== expected) {
        return {
            signal: 'routing-drift',
            detail: 'The reading routed to a different intent mode than expected.'
        };
    }

    if (intentMode === 'faceted' && grounding !== undefined) {
        const failure = groundingFailure(mappedFacets, grounding);

        if (failure !== undefined) {
            return { signal: 'ungrounded-facet', detail: failure };
        }
    }

    if (
        intentMode === 'faceted' &&
        typeof intentFacetCount === 'number' &&
        mappedFacetCount > 0 &&
        mappedFacetCount < intentFacetCount
    ) {
        return {
            signal: 'partial-collapse',
            detail: 'The reading mapped fewer facets than were analysed.'
        };
    }

    return { signal: 'ok' };
}
