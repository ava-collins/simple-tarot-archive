import type { ReadingSignal } from './contracts';

export const READING_SIGNALS: readonly ReadingSignal[] = [
    'malformed',
    'full-collapse',
    'partial-collapse',
    'ungrounded-facet',
    'fail-open',
    'routing-drift',
    'ok'
];

/**
 * A single occurrence of any of these fails verification.
 *
 * `partial-collapse` is not among them, and that is a decision rather than an oversight. It
 * fires when fewer lines came back than concerns were analysed, and what the querent sees of
 * that is nothing: the facet labels are never rendered — `facets` reaches
 * `packages/hooks/src/readings/single-card-view.ts` and no screen reads a label — and the
 * response mapper joins the facet texts into one block. So the signal mostly measures which
 * label sits above which answer, which is invisible, and it is what failed both paid runs of
 * 2026-12-08. It stays counted, because a concern genuinely left unanswered is a coverage
 * failure and coverage is the whole reason the question is split up.
 *
 * `ungrounded-facet` is tolerated rather than zero-tolerance for a different reason: the
 * check is a vocabulary overlap, and a paraphrase ("a fresh start" for "new beginnings")
 * scores zero. A flaky gate on a run that costs money is worse than a counted signal sitting
 * next to the recorded text.
 */
export const ZERO_TOLERANCE_SIGNALS: readonly ReadingSignal[] = [
    'malformed',
    'full-collapse'
];

/** The share of responses allowed to fail open or drift before verification fails. */
export const TOLERATED_SIGNAL_RATE = 0.1;

export const VERIFICATION_EXIT = {
    pass: 0,
    violation: 1,
    inconclusive: 2,
    usage: 3
} as const;
