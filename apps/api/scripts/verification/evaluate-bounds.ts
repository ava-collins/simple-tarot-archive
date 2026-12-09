import type { Grade, ReadingSignal } from './contracts';
import {
    READING_SIGNALS,
    TOLERATED_SIGNAL_RATE,
    ZERO_TOLERANCE_SIGNALS
} from './constants';

export type CaseOutcome =
    | { kind: 'graded'; caseId: string; grade: Grade }
    | { kind: 'infrastructure'; caseId: string; status: number };

type JudgedSignal = Exclude<ReadingSignal, 'ok'>;

export type BoundsVerdict = {
    verdict: 'pass' | 'fail' | 'inconclusive';
    graded: number;
    infrastructure: number;
    counts: Record<ReadingSignal, number>;
    rates: Record<ReadingSignal, number>;
    bounds: Record<JudgedSignal, number>;
    violations: string[];
};

/** One occurrence of a tolerated signal is always allowed, whatever the run size. */
const MINIMUM_TOLERATED_COUNT = 1;

const JUDGED_SIGNALS = READING_SIGNALS.filter(
    (signal): signal is JudgedSignal => signal !== 'ok'
);

function boundFor(signal: JudgedSignal): number {
    return ZERO_TOLERANCE_SIGNALS.includes(signal) ? 0 : TOLERATED_SIGNAL_RATE;
}

/** Every key is written out, so a new judged signal fails to compile until it is listed. */
const BOUNDS: Record<JudgedSignal, number> = {
    malformed: boundFor('malformed'),
    'full-collapse': boundFor('full-collapse'),
    'partial-collapse': boundFor('partial-collapse'),
    'ungrounded-facet': boundFor('ungrounded-facet'),
    'fail-open': boundFor('fail-open'),
    'routing-drift': boundFor('routing-drift')
};

/**
 * The project's tolerated-rate rule, `max(1, floor(count * rate))`, exported because the
 * facet-breadth guard in `summary.ts` applies the same rule to a different population and
 * must not re-derive it.
 */
export function toleratedCount(count: number, rate: number): number {
    return Math.max(MINIMUM_TOLERATED_COUNT, Math.floor(count * rate));
}

function allowedCount(signal: JudgedSignal, graded: number): number {
    const bound = BOUNDS[signal];
    if (bound === 0) return 0;
    return toleratedCount(graded, bound);
}

function emptySignalRecord(): Record<ReadingSignal, number> {
    return Object.fromEntries(
        READING_SIGNALS.map((signal) => [signal, 0])
    ) as Record<ReadingSignal, number>;
}

function violationMessage(
    signal: JudgedSignal,
    count: number,
    graded: number,
    allowed: number
): string {
    return `${signal}: ${count} of ${graded} graded responses, but at most ${allowed} allowed (bound ${BOUNDS[signal]}).`;
}

export function evaluateBounds(outcomes: CaseOutcome[]): BoundsVerdict {
    const counts = emptySignalRecord();
    const rates = emptySignalRecord();
    let graded = 0;
    let infrastructure = 0;

    for (const outcome of outcomes) {
        if (outcome.kind === 'graded') {
            graded += 1;
            counts[outcome.grade.signal] += 1;
        } else {
            infrastructure += 1;
        }
    }

    // A NaN rate would satisfy every `>` comparison and read as green.
    if (graded > 0) {
        for (const signal of READING_SIGNALS) rates[signal] = counts[signal] / graded;
    }

    const bounds = { ...BOUNDS };

    if (graded === 0) {
        return {
            verdict: 'inconclusive',
            graded,
            infrastructure,
            counts,
            rates,
            bounds,
            violations: []
        };
    }

    const violations = JUDGED_SIGNALS.flatMap((signal) => {
        const allowed = allowedCount(signal, graded);
        return counts[signal] > allowed
            ? [violationMessage(signal, counts[signal], graded, allowed)]
            : [];
    });

    return {
        verdict: violations.length === 0 ? 'pass' : 'fail',
        graded,
        infrastructure,
        counts,
        rates,
        bounds,
        violations
    };
}
