import type { ReadingFacet, ReadingResponse } from './reading-contracts';

export const SINGLE_CARD_SPREAD = 'single_card';

export type SingleCardView = {
    cardIndex: number;
    cardName: string;
    facets?: ReadingFacet[];
    position: string;
    reversed: boolean;
    summary: string;
    text: string;
};

/** The one card a single-card screen shows, or null when the reading isn't a single-card reading. */
export function toSingleCardView(reading: ReadingResponse): SingleCardView | null {
    const [card] = reading.positions;

    if (reading.spread !== SINGLE_CARD_SPREAD || reading.positions.length !== 1 || !card) {
        return null;
    }

    const { cardIndex, cardName, position, reversed, text } = card;

    return {
        cardIndex,
        cardName,
        ...(reading.facets === undefined ? {} : { facets: reading.facets }),
        position,
        reversed,
        summary: reading.summary,
        text
    };
}
