import type { ReadingSignal } from './contracts';

export const READING_SIGNALS: readonly ReadingSignal[] = [
    'malformed',
    'full-collapse',
    'partial-collapse',
    'fail-open',
    'routing-drift',
    'ok'
];

/** A single occurrence of any of these fails verification. */
export const ZERO_TOLERANCE_SIGNALS: readonly ReadingSignal[] = [
    'malformed',
    'full-collapse',
    'partial-collapse'
];

/** The share of responses allowed to fail open or drift before verification fails. */
export const TOLERATED_SIGNAL_RATE = 0.1;

export const VERIFICATION_EXIT = {
    pass: 0,
    violation: 1,
    inconclusive: 2,
    usage: 3
} as const;
