export const INTENT_SCHEMA_VERSION = 1 as const;

/** Facets beyond this are merged by the analyzer, not truncated by the validator. */
export const MAX_INTENT_FACETS = 5;

/** Rejected with a 400 rather than truncated: a shortened question answers less than was asked. */
export const MAX_QUESTION_CHARACTERS = 1_000;

export const MAX_INTENT_TOKENS = 512;

/** Classification wants repeatability, not the variety a reading wants. */
export const INTENT_TEMPERATURE = 0.2;

/** Bounds intent latency including SDK retries, which the abort cuts off. */
export const INTENT_DEADLINE_MS = 4_000;

/**
 * `wildcard` is a question that is not a question: gibberish, a test string, a fragment
 * with no discernible ask. Kept apart from `guidance` because a vague question and a
 * nonsense one are different inputs, and the harness should be able to count each.
 */
export const INTENT_MODES = ['guidance', 'faceted', 'wildcard'] as const;

/**
 * Generic life domains, owned by this repository. The private corpus repository owns what
 * each value means in corpus terms; this list is the contract between the two.
 */
export const INTENT_DOMAINS = [
    'work',
    'money',
    'relationships',
    'health',
    'home',
    'purpose',
    'creativity',
    'conflict',
    'change',
    'self',
    'hidden-knowledge'
] as const;

/** Derived for wildcard mode, where the unseen is the whole subject. */
export const WILDCARD_INTENT_DOMAIN = 'hidden-knowledge' as const;

export const INTENT_TIME_HORIZONS = [
    'immediate',
    'near-term',
    'long-term',
    'unspecified'
] as const;
