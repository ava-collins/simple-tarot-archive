import { describe, expect, it } from 'vitest';

import type { ReadingResponse } from './reading-contracts';
import { toSingleCardView } from './single-card-view';

const fool = {
    cardIndex: 0,
    cardName: 'Fool',
    position: 'guidance',
    reversed: false,
    text: 'The Fool upright invites a curious first step.'
};

const readingWith = (overrides: Partial<ReadingResponse>): ReadingResponse => ({
    citations: [],
    metadata: { itemCount: 1, mode: 'local' },
    positions: [fool],
    readingId: 'local-single_card-0',
    spread: 'single_card',
    summary: 'A clear beginning asks for curiosity.',
    ...overrides
});

describe('toSingleCardView', () => {
    it('maps a single-card reading to its one card and summary', () => {
        expect(toSingleCardView(readingWith({}))).toEqual({
            cardIndex: 0,
            cardName: 'Fool',
            position: 'guidance',
            reversed: false,
            summary: 'A clear beginning asks for curiosity.',
            text: 'The Fool upright invites a curious first step.'
        });
    });

    it('rejects spreads other than single_card', () => {
        expect(toSingleCardView(readingWith({ spread: 'three_card' }))).toBeNull();
    });

    it('rejects single-card readings with no positions', () => {
        expect(toSingleCardView(readingWith({ positions: [] }))).toBeNull();
    });

    it('rejects single-card readings with more than one position', () => {
        expect(toSingleCardView(readingWith({ positions: [fool, fool] }))).toBeNull();
    });

    it('exposes the facets of a faceted reading', () => {
        const facets = [
            { id: 'facet-1', label: 'Losing the job', text: 'The Tower unsettles it.' },
            { id: 'facet-2', label: 'Time to rehire', text: 'The wait may be short.' }
        ];

        expect(toSingleCardView(readingWith({ facets }))?.facets).toEqual(facets);
    });

    it('omits facets for a reading that has none', () => {
        expect('facets' in (toSingleCardView(readingWith({})) ?? {})).toBe(false);
    });
});
