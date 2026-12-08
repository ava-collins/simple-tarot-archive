import { describe, expect, it } from 'vitest';
import type { BoundsVerdict } from './evaluate-bounds';
import {
    facetedReading,
    facetedReadingWithProfileArn,
    partialCollapseReading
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
    it('carries no reading text', () => {
        const record = verdictCaseRecordFrom(
            { kind: 'graded', caseId: 'faceted-1', grade: { signal: 'ok' } },
            'faceted',
            facetedReading
        );
        const serialized = JSON.stringify(record);
        expect(serialized).not.toContain(facetedReading.summary);
        expect(serialized).not.toContain(
            facetedReading.facets?.[0]?.text ?? 'facet text'
        );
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
