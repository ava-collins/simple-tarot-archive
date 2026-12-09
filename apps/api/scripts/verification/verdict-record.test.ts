import { describe, expect, it } from 'vitest';
import type { BoundsVerdict } from './evaluate-bounds';
import {
    facetedReading,
    facetedReadingWithProfileArn,
    fullCollapseReading,
    partialCollapseReading,
    partialCollapseReadingWithArnInFacetText
} from './response-fixtures';
import {
    buildVerdictFile,
    runOutcomeFrom,
    verdictCaseRecordFrom,
    type VerdictFile
} from './verdict-record';

describe('verdictCaseRecordFrom', () => {
    it('never carries modelId', () => {
        const record = verdictCaseRecordFrom(
            { kind: 'graded', caseId: 'faceted-1', grade: { signal: 'ok' } },
            'faceted',
            facetedReadingWithProfileArn
        );
        expect(JSON.stringify(record)).not.toMatch(/arn:aws/);
        expect(record).not.toHaveProperty('modelId');
    });
    it('records reading text for a faceted case that graded ok', () => {
        // The faceted signals are structural and filler satisfies them, so a passing
        // faceted case is unverified until someone reads whether its lines interpret the
        // card. That judgement cannot be counted, so the text has to be in the file.
        const record = verdictCaseRecordFrom(
            { kind: 'graded', caseId: 'faceted-1', grade: { signal: 'ok' } },
            'faceted',
            facetedReading
        );

        expect(record.reading?.summary).toBe(facetedReading.summary);
        expect(record.reading?.facets).toEqual(facetedReading.facets);
    });
    it('carries no reading text for a non-faceted case that graded ok', () => {
        const record = verdictCaseRecordFrom(
            { kind: 'graded', caseId: 'guidance', grade: { signal: 'ok' } },
            'guidance',
            facetedReading
        );
        const serialized = JSON.stringify(record);

        expect(serialized).not.toContain(facetedReading.summary);
        expect(serialized).not.toContain(
            facetedReading.facets?.[0]?.text ?? 'facet text'
        );
        expect(record).not.toHaveProperty('reading');
    });
    it('records the summary and the mapped facets for a partial collapse', () => {
        const record = verdictCaseRecordFrom(
            {
                kind: 'graded',
                caseId: 'faceted-1',
                grade: { signal: 'partial-collapse' }
            },
            'faceted',
            partialCollapseReading
        );
        // Exact, and in order: the mapper pairs lines with analysed facets by position, so
        // which text sits under which label is the whole diagnosis. A set comparison or a
        // `toMatchObject` on the first entry would not see a shift.
        expect(record.reading).toEqual({
            summary: 'A hopeful opening.',
            facets: [
                { id: 'work', label: 'Work', text: 'Take the offer slowly.' },
                { id: 'money', label: 'Money', text: 'Hold your reserves.' }
            ]
        });
    });
    it('records the collapsed paragraph of a full collapse, which has no facets left', () => {
        const record = verdictCaseRecordFrom(
            {
                kind: 'graded',
                caseId: 'faceted-1',
                grade: { signal: 'full-collapse' }
            },
            'faceted',
            fullCollapseReading
        );
        expect(record.reading).toEqual({
            summary: 'One paragraph holding the summary and every concern.'
        });
    });
    it('copies only id, label and text out of a facet', () => {
        const record = verdictCaseRecordFrom(
            {
                kind: 'graded',
                caseId: 'faceted-1',
                grade: { signal: 'partial-collapse' }
            },
            'faceted',
            {
                summary: 'A hopeful opening.',
                facets: [
                    {
                        id: 'work',
                        label: 'Work',
                        text: 'Take the offer slowly.',
                        promptEcho: 'a field the response gained later'
                    }
                ],
                metadata: { intentFacetCount: 3, intentMode: 'faceted' }
            }
        );
        expect(record.reading?.facets).toEqual([
            { id: 'work', label: 'Work', text: 'Take the offer slowly.' }
        ]);
    });
    it('records no facets when one entry is not a complete facet', () => {
        const record = verdictCaseRecordFrom(
            { kind: 'graded', caseId: 'faceted-1', grade: { signal: 'malformed' } },
            'faceted',
            {
                summary: 'A hopeful opening.',
                facets: [{ id: 'work', label: 'Work', text: 'Take the offer slowly.' }, 7],
                metadata: { intentFacetCount: 3, intentMode: 'faceted' }
            }
        );
        // All or nothing: a ragged list is what `detail` describes, and reproducing the
        // entries that happen to be well formed would misreport which ones arrived.
        expect(record.reading).toEqual({ summary: 'A hopeful opening.' });
    });
    it('records no reading for an infrastructure case, which has no body at all', () => {
        const record = verdictCaseRecordFrom(
            { kind: 'infrastructure', caseId: 'faceted-4', status: 503 },
            'faceted',
            undefined
        );
        expect(record).not.toHaveProperty('reading');
    });
    it('records both facet counts so a partial collapse is readable', () => {
        const record = verdictCaseRecordFrom(
            {
                kind: 'graded',
                caseId: 'faceted-1',
                grade: { signal: 'partial-collapse' }
            },
            'faceted',
            partialCollapseReading
        );
        expect(record).toMatchObject({ intentFacetCount: 3, facetCount: 2 });
    });
    it('records an infrastructure failure with its status and no grade', () => {
        const record = verdictCaseRecordFrom(
            { kind: 'infrastructure', caseId: 'faceted-4', status: 503 },
            'faceted',
            undefined
        );
        expect(record).toMatchObject({ signal: 'infrastructure', httpStatus: 503 });
    });
});

const arn = 'arn:aws:bedrock:us-east-2:123456789012:application-inference-profile/abc123';

const result: BoundsVerdict = {
    verdict: 'pass',
    graded: 1,
    infrastructure: 0,
    counts: {
        'malformed': 0,
        'full-collapse': 0,
        'partial-collapse': 0,
        'fail-open': 0,
        'routing-drift': 0,
        'ok': 1
    },
    rates: {
        'malformed': 0,
        'full-collapse': 0,
        'partial-collapse': 0,
        'fail-open': 0,
        'routing-drift': 0,
        'ok': 1
    },
    bounds: {
        'malformed': 0,
        'full-collapse': 0,
        'partial-collapse': 0.05,
        'fail-open': 0,
        'routing-drift': 0.05
    },
    violations: [`detail leaked ${arn}`]
};

const verdictInputWithArnBearingCases: VerdictFile = {
    startedAt: '2026-12-08T00:00:00.000Z',
    finishedAt: '2026-12-08T00:01:00.000Z',
    baseUrl: 'http://127.0.0.1:4100',
    stackName: 'stack-123456789012',
    corpusVersion: 'v1',
    runs: 1,
    cases: [
        {
            caseId: 'faceted-1',
            expected: 'faceted' as const,
            signal: 'ok' as const,
            detail: `modelId was ${arn}`
        }
    ],
    result,
    runOutcome: { exitCode: 1, status: 'violation' }
};

/** The same shape with nothing to redact, so the sweep must be an identity on it. */
const secretFreeVerdictInput: VerdictFile = {
    ...verdictInputWithArnBearingCases,
    stackName: 'SimpleTarotBedrockRag-dev',
    cases: [
        {
            caseId: 'faceted-1',
            expected: 'faceted',
            signal: 'ok',
            intentMode: 'faceted',
            intentFacetCount: 3,
            facetCount: 3
        }
    ],
    result: { ...result, violations: [] },
    runOutcome: { exitCode: 0, status: 'pass' }
};

/**
 * Reading text is the deepest strings the file carries, and the only ones not chosen by the
 * driver. These two fixtures are what hold the sweep to that depth.
 */
const verdictInputWithArnBearingFacetText: VerdictFile = {
    ...secretFreeVerdictInput,
    cases: [
        {
            caseId: 'faceted-1',
            expected: 'faceted',
            signal: 'partial-collapse',
            intentMode: 'faceted',
            intentFacetCount: 3,
            facetCount: 2,
            reading: {
                summary: partialCollapseReadingWithArnInFacetText.summary,
                facets: partialCollapseReadingWithArnInFacetText.facets ?? []
            }
        }
    ]
};

const secretFreeVerdictInputWithReading: VerdictFile = {
    ...secretFreeVerdictInput,
    cases: [
        {
            caseId: 'faceted-1',
            expected: 'faceted',
            signal: 'partial-collapse',
            intentMode: 'faceted',
            intentFacetCount: 3,
            facetCount: 2,
            reading: {
                summary: 'A hopeful opening.',
                facets: [
                    { id: 'work', label: 'Work', text: 'Take the offer slowly.' },
                    { id: 'money', label: 'Money', text: 'Hold your reserves.' }
                ]
            }
        }
    ]
};

describe('buildVerdictFile', () => {
    it('serializes with no arn and no account id anywhere', () => {
        expect(
            JSON.stringify(buildVerdictFile(verdictInputWithArnBearingCases))
        ).not.toMatch(/arn:aws|\b\d{12}\b/);
    });
    it('leaves numbers untouched', () => {
        const file = buildVerdictFile(verdictInputWithArnBearingCases);
        expect(file.runs).toBe(1);
        expect(file.result.graded).toBe(1);
        expect(file.result.rates.ok).toBe(1);
    });
    it('changes nothing at all when there is no secret to redact', () => {
        // The two assertions above can only see that secrets are gone. A sweep that
        // blanked every string, dropped a field or turned an array into an object would
        // satisfy them both -- and `buildVerdictFile` is typed `VerdictFile -> VerdictFile`
        // while `redactStrings` can structurally reshape. This is the only check that it
        // does not, and the whole redaction design rests on it.
        expect(buildVerdictFile(secretFreeVerdictInput)).toEqual(secretFreeVerdictInput);
    });
    it('redacts an arn that reached a facet text', () => {
        // The sweep is recursive, so this is not a new mechanism -- but reading text put a
        // new, model-authored depth under `cases`, and the doc's rule is that no field
        // enters this file without a test saying what redacts it. This is that test.
        expect(
            JSON.stringify(buildVerdictFile(verdictInputWithArnBearingFacetText))
        ).not.toMatch(/arn:aws|\b\d{12}\b/);
    });
    it('changes nothing in a reading record that holds no secret', () => {
        expect(buildVerdictFile(secretFreeVerdictInputWithReading)).toEqual(
            secretFreeVerdictInputWithReading
        );
    });
    it('carries the run outcome through, so the file says how the run exited', () => {
        expect(buildVerdictFile(verdictInputWithArnBearingCases).runOutcome).toEqual({
            exitCode: 1,
            status: 'violation'
        });
    });
});

describe('runOutcomeFrom', () => {
    const boundsVerdict = (verdict: BoundsVerdict['verdict']): BoundsVerdict => ({
        ...result,
        verdict,
        violations: []
    });

    it('passes a clean run through as exit 0', () => {
        expect(runOutcomeFrom(boundsVerdict('pass'))).toEqual({
            exitCode: 0,
            status: 'pass'
        });
    });
    it('reports a bound violation as exit 1', () => {
        expect(runOutcomeFrom(boundsVerdict('fail'))).toEqual({
            exitCode: 1,
            status: 'violation'
        });
    });
    it('turns a passing but unmeasured run into exit 2, keeping the reason', () => {
        expect(runOutcomeFrom(boundsVerdict('pass'), 'breadth was not measured')).toEqual({
            couldNotEvaluate: 'breadth was not measured',
            exitCode: 2,
            status: 'inconclusive'
        });
    });
    it('keeps exit 1 when a violating run was also unmeasured, and still says so', () => {
        // A violation outranks an unmeasurability, and the reason is recorded either way.
        expect(runOutcomeFrom(boundsVerdict('fail'), 'breadth was not measured')).toEqual({
            couldNotEvaluate: 'breadth was not measured',
            exitCode: 1,
            status: 'violation'
        });
    });
});
