import { describe, expect, it } from 'vitest';
import { gradeReadingResponse } from './grade-reading-response';
import {
    facetedReading,
    failOpenReading,
    fixtureGrounding,
    fullCollapseReading,
    groundedFacetedReading,
    guidanceReading,
    partialCollapseReading,
    thinFacetedReading,
    ungroundedFacetedReading,
    wildcardReading
} from './response-fixtures';

describe('gradeReadingResponse', () => {
    it('grades a complete faceted reading ok', () => {
        expect(gradeReadingResponse(facetedReading, 'faceted').signal).toBe('ok');
    });
    it('grades a card-grounded faceted reading ok', () => {
        expect(
            gradeReadingResponse(groundedFacetedReading, 'faceted', fixtureGrounding)
                .signal
        ).toBe('ok');
    });
    it('grades facet lines with none of the card in them ungrounded', () => {
        const grade = gradeReadingResponse(
            ungroundedFacetedReading,
            'faceted',
            fixtureGrounding
        );

        expect(grade.signal).toBe('ungrounded-facet');
        expect(grade.detail).toBe(
            "A facet line shares no word with the card's own keywords or title."
        );
    });
    it('grades a one-sentence facet line ungrounded, and says which fault it is', () => {
        const grade = gradeReadingResponse(
            thinFacetedReading,
            'faceted',
            fixtureGrounding
        );

        expect(grade.signal).toBe('ungrounded-facet');
        expect(grade.detail).toBe(
            'A facet line is shorter than the two sentences the prompt requires.'
        );
    });
    it('grades grounding before partial collapse', () => {
        // Deliberate: on the paid runs of 2026-12-08 six or seven faceted readings in ten
        // collapsed partially, so grounding placed second would be masked on exactly the
        // readings most in need of it.
        const grade = gradeReadingResponse(
            {
                ...ungroundedFacetedReading,
                facets: ungroundedFacetedReading.facets?.slice(0, 2)
            },
            'faceted',
            fixtureGrounding
        );

        expect(grade.signal).toBe('ungrounded-facet');
    });
    it('cannot grade grounding when no card vocabulary is supplied', () => {
        expect(gradeReadingResponse(ungroundedFacetedReading, 'faceted').signal).toBe(
            'ok'
        );
    });
    it('never grades a non-faceted reading ungrounded', () => {
        expect(
            gradeReadingResponse(guidanceReading, 'guidance', fixtureGrounding).signal
        ).toBe('ok');
        expect(
            gradeReadingResponse(wildcardReading, 'wildcard', fixtureGrounding).signal
        ).toBe('ok');
    });
    it('grades intentFallback with faceted mode a full collapse', () => {
        expect(gradeReadingResponse(fullCollapseReading, 'faceted').signal).toBe(
            'full-collapse'
        );
    });
    it('grades fewer mapped facets than analysed a partial collapse', () => {
        expect(gradeReadingResponse(partialCollapseReading, 'faceted').signal).toBe(
            'partial-collapse'
        );
    });
    it('grades a classifier fail-open as fail-open, not routing drift', () => {
        expect(gradeReadingResponse(failOpenReading, 'faceted').signal).toBe('fail-open');
    });
    it('grades an unexpected mode without fallback as routing drift', () => {
        expect(gradeReadingResponse(guidanceReading, 'faceted').signal).toBe(
            'routing-drift'
        );
    });
    it('grades the wildcard case ok when it routes to wildcard', () => {
        expect(gradeReadingResponse(wildcardReading, 'wildcard').signal).toBe('ok');
    });
    it('rejects facets with no intent facet count', () => {
        const body = { ...facetedReading, metadata: { ...facetedReading.metadata } };
        delete (body.metadata as Record<string, unknown>).intentFacetCount;
        expect(gradeReadingResponse(body, 'faceted').signal).toBe('malformed');
    });
    it('rejects an empty facets array with no fallback flag', () => {
        expect(
            gradeReadingResponse({ ...facetedReading, facets: [] }, 'faceted').signal
        ).toBe('malformed');
    });
    it('rejects more mapped facets than analysed', () => {
        const body = {
            ...facetedReading,
            metadata: { ...facetedReading.metadata, intentFacetCount: 1 }
        };
        expect(gradeReadingResponse(body, 'faceted').signal).toBe('malformed');
    });
    it('rejects a missing intent mode', () => {
        const body = { ...facetedReading, metadata: { ...facetedReading.metadata } };
        delete (body.metadata as Record<string, unknown>).intentMode;
        expect(gradeReadingResponse(body, 'faceted').signal).toBe('malformed');
    });
    it('rejects an unknown intent mode', () => {
        const body = {
            ...facetedReading,
            metadata: { ...facetedReading.metadata, intentMode: 'oracular' }
        };
        expect(gradeReadingResponse(body, 'faceted').signal).toBe('malformed');
    });
    it('rejects a non-object body', () => {
        expect(gradeReadingResponse('ok', 'faceted').signal).toBe('malformed');
    });
    it('grades a fail-open as fail-open even when the expected mode differs', () => {
        expect(gradeReadingResponse(failOpenReading, 'wildcard').signal).toBe('fail-open');
    });
    it('rejects a wildcard reading carrying a fallback flag', () => {
        const body = {
            ...wildcardReading,
            metadata: { ...wildcardReading.metadata, intentFallback: true }
        };
        expect(gradeReadingResponse(body, 'wildcard').signal).toBe('malformed');
    });
    it('rejects an intent fallback flag of false', () => {
        const body = {
            ...facetedReading,
            metadata: { ...facetedReading.metadata, intentFallback: false }
        };
        expect(gradeReadingResponse(body, 'faceted').signal).toBe('malformed');
    });
    it('rejects a non-integer intent facet count', () => {
        const body = {
            ...facetedReading,
            metadata: { ...facetedReading.metadata, intentFacetCount: 2.5 }
        };
        expect(gradeReadingResponse(body, 'faceted').signal).toBe('malformed');
    });
    it('rejects a facet missing its text', () => {
        const body = {
            ...facetedReading,
            facets: [{ id: 'work', label: 'Work' }, ...(facetedReading.facets ?? []).slice(1)]
        };
        expect(gradeReadingResponse(body, 'faceted').signal).toBe('malformed');
    });
});
