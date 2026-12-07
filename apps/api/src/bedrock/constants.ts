export const GENERAL_READING_INTENT = 'General tarot reading.';
export const MAX_RETRIEVAL_RESULT_CHARACTERS = 2_000;
export const MAX_RETRIEVAL_EVIDENCE_CHARACTERS = 8_000;
export const MAX_GENERATION_TOKENS = 3_072;

/**
 * Faceted single-card readings return up to 1 + MAX_INTENT_FACETS lines of 2-3 sentences,
 * so they need more room than the two-line guidance reading. Raising the cap, rather than
 * adding a third Converse call, is what keeps truncation from costing the whole reading.
 */
export const MAX_FACETED_GENERATION_TOKENS = 4_096;
export const GENERATION_TEMPERATURE = 0.7;
