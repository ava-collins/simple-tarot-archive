import type { IntentMode } from '../../src/intent/contracts';

/**
 * One live case: the question to send and the intent mode the classifier is expected to
 * route it to. Data only — no card, no spread, no repetition count. The driver owns those,
 * so a question can be reworded here without touching it.
 */
export type VerificationCase = {
    caseId: string;
    expected: IntentMode;
    question: string;
};

/** Open-ended and non-specific: nothing here names a concern to break out. */
export const GUIDANCE_CASE: VerificationCase = {
    caseId: 'guidance',
    expected: 'guidance',
    question: 'What should I be paying attention to in my life right now?'
};

/**
 * The case the whole harness exists for, and the only one that repeats. The question must
 * reliably raise several *distinct* concerns, because a facet count of one makes partial
 * collapse unmeasurable: three plainly separate asks, each in a different life domain, so
 * merging them is not the easier reading of the question.
 */
export const FACETED_CASE: VerificationCase = {
    caseId: 'faceted',
    expected: 'faceted',
    question:
        'I have been offered a job in another city. Should I take the role, can I afford the move on the salary offered, and what will the distance do to my relationship?'
};

/** Not a question at all: random characters with no discernible ask. */
export const WILDCARD_CASE: VerificationCase = {
    caseId: 'wildcard',
    expected: 'wildcard',
    question: 'zxqw plrgh 8842 ;;; asdfgh mmmm'
};
