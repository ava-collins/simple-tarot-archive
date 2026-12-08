import { INTENT_MODES } from '../../src/intent/constants';
import type { IntentMode } from '../../src/intent/contracts';
import type { ReadingFacet } from '../../src/readings/contracts';
import type { Grade } from './contracts';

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
 * then partial collapse. A fallback response is never also assessed for drift or collapse.
 *
 * The well-formedness check covers only the fields graded here. It is not a second
 * `ReadingResponse` validator.
 */
export function gradeReadingResponse(body: unknown, expected: IntentMode): Grade {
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

    const mappedFacetCount = Array.isArray(facets) ? facets.length : 0;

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
