export type ReadingSignal =
    | 'malformed'
    | 'full-collapse'
    | 'partial-collapse'
    | 'ungrounded-facet'
    | 'fail-open'
    | 'routing-drift'
    | 'ok';

/** `detail` is a fixed reason string, never request or reading content. */
export type Grade = { signal: ReadingSignal; detail?: string };

/**
 * The drawn card's own words, for judging whether an answer interprets it rather than
 * restating the concern back at the querent.
 *
 * `vocabulary` deliberately excludes the single-card themes. `singleCardThemesFor` keys them
 * on the card's arcana, suit, number, and element, so every card sharing one of those traits
 * gets the same sentence: an answer grounded only in a theme would read the same way had a
 * different card of the same suit been drawn, which is the thing being measured. The
 * keywords and the title are the only card-specific material in the request.
 */
export type CardGrounding = { vocabulary: string[] };
