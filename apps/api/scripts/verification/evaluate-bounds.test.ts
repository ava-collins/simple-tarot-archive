import { describe, expect, it } from 'vitest';
import type { ReadingSignal } from './contracts';
import { TOLERATED_SIGNAL_RATE, ZERO_TOLERANCE_SIGNALS } from './constants';
import { evaluateBounds, type CaseOutcome } from './evaluate-bounds';

function gradedRun(counts: Partial<Record<ReadingSignal, number>>): CaseOutcome[] {
    const outcomes: CaseOutcome[] = [];
    for (const [signal, count] of Object.entries(counts) as [ReadingSignal, number][]) {
        for (let index = 0; index < count; index += 1) {
            outcomes.push({
                kind: 'graded',
                caseId: `${signal}-${index}`,
                grade: { signal }
            });
        }
    }
    return outcomes;
}

function infrastructureRun(count: number, status: number): CaseOutcome[] {
    return Array.from({ length: count }, (_, index) => ({
        kind: 'infrastructure' as const,
        caseId: `infrastructure-${index}`,
        status
    }));
}

describe('evaluateBounds', () => {
    it('passes a clean run', () => {
        const result = evaluateBounds(gradedRun({ ok: 12 }));
        expect(result.verdict).toBe('pass');
        expect(result.violations).toEqual([]);
    });
    it('fails on a single full collapse', () => {
        const result = evaluateBounds(gradedRun({ ok: 11, 'full-collapse': 1 }));
        expect(result.verdict).toBe('fail');
    });
    it('tolerates one partial collapse in twelve', () => {
        // Downgraded from zero tolerance on 2026-12-08: the facet labels are never
        // rendered, so which label sits above which answer is invisible to the querent.
        expect(evaluateBounds(gradedRun({ ok: 11, 'partial-collapse': 1 })).verdict).toBe(
            'pass'
        );
    });
    it('fails on two partial collapses in twelve', () => {
        expect(evaluateBounds(gradedRun({ ok: 10, 'partial-collapse': 2 })).verdict).toBe(
            'fail'
        );
    });
    it('tolerates one ungrounded facet in twelve and fails on two', () => {
        expect(
            evaluateBounds(gradedRun({ ok: 11, 'ungrounded-facet': 1 })).verdict
        ).toBe('pass');
        expect(
            evaluateBounds(gradedRun({ ok: 10, 'ungrounded-facet': 2 })).verdict
        ).toBe('fail');
    });
    it('fails on a single malformed body', () => {
        expect(evaluateBounds(gradedRun({ ok: 11, malformed: 1 })).verdict).toBe('fail');
    });
    it('tolerates one fail-open in twelve', () => {
        expect(evaluateBounds(gradedRun({ ok: 11, 'fail-open': 1 })).verdict).toBe('pass');
    });
    it('fails on two fail-opens in twelve', () => {
        expect(evaluateBounds(gradedRun({ ok: 10, 'fail-open': 2 })).verdict).toBe('fail');
    });
    it('tolerates five routing drifts in fifty', () => {
        expect(evaluateBounds(gradedRun({ ok: 45, 'routing-drift': 5 })).verdict).toBe(
            'pass'
        );
    });
    it('fails on six routing drifts in fifty', () => {
        expect(evaluateBounds(gradedRun({ ok: 44, 'routing-drift': 6 })).verdict).toBe(
            'fail'
        );
    });
    it('reports inconclusive when every case failed on infrastructure', () => {
        const result = evaluateBounds(infrastructureRun(12, 503));
        expect(result.verdict).toBe('inconclusive');
        expect(result.violations).toEqual([]);
        expect(result.infrastructure).toBe(12);
    });
    it('does not count infrastructure failures in the rate denominator', () => {
        const result = evaluateBounds([
            ...gradedRun({ ok: 10 }),
            ...infrastructureRun(10, 429)
        ]);
        expect(result.graded).toBe(10);
        expect(result.rates['fail-open']).toBe(0);
    });
    it('never reports a NaN rate, even when nothing was graded', () => {
        const result = evaluateBounds(infrastructureRun(3, 503));
        for (const rate of Object.values(result.rates)) {
            expect(Number.isNaN(rate)).toBe(false);
        }
    });
    it('names the signal, count, denominator and bound in a violation', () => {
        const result = evaluateBounds(gradedRun({ ok: 10, 'fail-open': 2 }));
        expect(result.violations).toEqual([
            'fail-open: 2 of 12 graded responses, but at most 1 allowed (bound 0.1).'
        ]);
    });
    it('derives the bounds from the shared constants', () => {
        const { bounds } = evaluateBounds(gradedRun({ ok: 1 }));
        for (const signal of ZERO_TOLERANCE_SIGNALS) {
            expect(bounds[signal as keyof typeof bounds]).toBe(0);
        }
        expect(bounds['fail-open']).toBe(TOLERATED_SIGNAL_RATE);
        expect(bounds['routing-drift']).toBe(TOLERATED_SIGNAL_RATE);
    });
    it('fails a real violation even with many infrastructure outcomes alongside', () => {
        const result = evaluateBounds([
            ...gradedRun({ ok: 10, 'fail-open': 2 }),
            ...infrastructureRun(20, 503)
        ]);
        expect(result.graded).toBe(12);
        expect(result.infrastructure).toBe(20);
        expect(result.verdict).toBe('fail');
    });
});
