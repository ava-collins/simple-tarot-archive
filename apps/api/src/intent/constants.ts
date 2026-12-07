export const INTENT_SCHEMA_VERSION = 1 as const;

/** Facets beyond this are merged by the analyzer, not truncated by the validator. */
export const MAX_INTENT_FACETS = 5;

/** Rejected with a 400 rather than truncated: a shortened question answers less than was asked. */
export const MAX_QUESTION_CHARACTERS = 1_000;

export const MAX_INTENT_TOKENS = 512;

/** Classification wants repeatability, not the variety a reading wants. */
export const INTENT_TEMPERATURE = 0.2;

/** Bounds how long the intent call may cost before it falls open. */
export const INTENT_DEADLINE_MS = 4_000;

/**
 * The intent call gets its own retry budget, separate from generation's. It is allowed to
 * fail open; the generation call after it is not, and both draw on one account-level
 * Bedrock token bucket. Retrying the call that may fail would make the throttle the
 * querent actually sees more likely, and the deadline cannot prevent that: it bounds how
 * long a failure costs, not how much of the budget it spends.
 */
export const INTENT_MAX_ATTEMPTS = 1;

/**
 * `label` is published to the client as `facets[].label`, which the response contract
 * calls a short noun phrase. Nothing downstream re-checks it, so the cap is what keeps
 * that promise; an over-long one is rejected rather than truncated, and the reading
 * falls open to today's two-line form.
 */
export const MAX_FACET_LABEL_CHARACTERS = 80;

/** A restatement of one concern, not a retelling of the question. */
export const MAX_FACET_CONCERN_CHARACTERS = 300;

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
