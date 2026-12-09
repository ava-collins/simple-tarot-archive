import { describe, expect, it } from 'vitest';
import type { IntentMode } from '../../src/intent/contracts';
import type { ReadingSignal } from './contracts';
import type { CaseOutcome } from './evaluate-bounds';
import { reportFor, verdictPathFor, writeFailureLine, type ReportInput } from './report';
import { facetBreadthAbort, interruptedAfterReadingsLine } from './summary';
import { verdictCaseRecordFrom } from './verdict-record';

type Entry = { body?: unknown; expected: IntentMode; outcome: CaseOutcome };

const CHILD_OUTPUT = 'child says: 503 from Bedrock';

const readingBody = (
    intentMode: IntentMode,
    intentFacetCount: number,
    mapped: number
) => ({
    ...(mapped === 0
        ? {}
        : {
              facets: Array.from({ length: mapped }, (_, index) => ({
                  id: `facet-${index}`,
                  label: 'A concern',
                  text: 'One answered line.'
              }))
          }),
    metadata: {
        composerMode: 'enabled',
        intentFacetCount,
        intentMode,
        itemCount: 1,
        mode: 'bedrock'
    }
});

const graded = (
    caseId: string,
    expected: IntentMode,
    signal: ReadingSignal,
    body: unknown
): Entry => ({
    body,
    expected,
    outcome: { caseId, grade: { signal }, kind: 'graded' }
});

const faceted = (facets: number, signal: ReadingSignal = 'ok'): Entry =>
    graded('faceted', 'faceted', signal, readingBody('faceted', facets, facets));

const guidance = (): Entry =>
    graded('guidance', 'guidance', 'ok', readingBody('guidance', 0, 0));

const wildcard = (): Entry =>
    graded('wildcard', 'wildcard', 'ok', readingBody('wildcard', 0, 0));

const lost = (status: number): Entry => ({
    expected: 'faceted',
    outcome: { caseId: 'faceted', kind: 'infrastructure', status }
});

const times = (count: number, make: () => Entry): Entry[] =>
    Array.from({ length: count }, make);

const plan = (...middle: Entry[]): Entry[] => [guidance(), ...middle, wildcard()];

/** Passes the bounds and every breadth check. */
const cleanRun = (): Entry[] => plan(...times(10, () => faceted(3)));

/** Every graded faceted reading analysed one facet. The bounds verdict is `pass`. */
const everyReadingMerged = (): Entry[] => plan(...times(10, () => faceted(1)));

/** Two of ten merged: more than the one the tolerance allows, not all of them. */
const mergedBeyondTolerance = (): Entry[] =>
    plan(...times(2, () => faceted(1)), ...times(8, () => faceted(3)));

/** Every faceted reading lost to a 503; the other two graded ok. */
const noFacetedGradeable = (): Entry[] => plan(...times(10, () => lost(503)));

/** A genuine violation, with breadth unmeasurable as well. */
const violationAndCollapse = (): Entry[] =>
    plan(faceted(1, 'full-collapse'), ...times(9, () => faceted(1)));

/** A genuine violation with breadth measured fine. */
const violationOnly = (): Entry[] =>
    plan(faceted(3, 'full-collapse'), ...times(9, () => faceted(3)));

const inputFor = (
    entries: Entry[],
    overrides: Partial<ReportInput> = {}
): ReportInput => ({
    baseUrl: 'http://127.0.0.1:41234',
    card: {
        cardIndex: 0,
        cardName: 'Dawn Keeper',
        keywords: ['The First Lantern', 'beginnings', 'courage'],
        position: 'guidance',
        reversed: false
    },
    cases: entries.map(entry =>
        verdictCaseRecordFrom(entry.outcome, entry.expected, entry.body)
    ),
    childOutput: CHILD_OUTPUT,
    corpusVersion: 'a'.repeat(64),
    finishedAt: '2026-12-08T00:04:00.000Z',
    generationModelId: 'test-generation-model',
    interrupted: false,
    outcomes: entries.map(entry => entry.outcome),
    region: 'us-east-2',
    runs: entries.filter(entry => entry.expected === 'faceted').length,
    stackName: 'SimpleTarotBedrockRag-dev',
    startedAt: '2026-12-08T00:00:00.000Z',
    ...overrides
});

const reportOf = (entries: Entry[], overrides: Partial<ReportInput> = {}) =>
    reportFor(inputFor(entries, overrides));

const everyScenario: [string, () => Entry[]][] = [
    ['a clean run', cleanRun],
    ['every faceted reading merged', everyReadingMerged],
    ['more merged than tolerated', mergedBeyondTolerance],
    ['no faceted reading gradeable', noFacetedGradeable],
    ['a violation and a breadth abort', violationAndCollapse],
    ['a violation alone', violationOnly]
];

const breadthCauses: [string, () => Entry[]][] = [
    ['every graded faceted reading raised one concern', everyReadingMerged],
    ['more merged than the tolerated rate', mergedBeyondTolerance],
    ['no faceted reading gradeable at all', noFacetedGradeable]
];

const stderrTexts = (lines: { stream: string; text: string }[]): string[] =>
    lines.filter(line => line.stream === 'stderr').map(line => line.text);

describe('reportFor', () => {
    describe('the exit status and the recorded status', () => {
        for (const [name, entries] of everyScenario) {
            it(`are one value for ${name}`, () => {
                const report = reportOf(entries());

                expect(report.exitCode).toBe(report.file.runOutcome.exitCode);
            });
        }

        it('stay one value when interrupted and when no child was spawned', () => {
            for (const [, entries] of everyScenario) {
                for (const interrupted of [true, false]) {
                    for (const childOutput of [CHILD_OUTPUT, undefined]) {
                        const report = reportOf(entries(), { childOutput, interrupted });

                        expect(report.exitCode).toBe(report.file.runOutcome.exitCode);
                    }
                }
            }
        });
    });

    describe('what is printed before and after the verdict write', () => {
        it('puts only the summary, on stdout, before the write', () => {
            for (const [, entries] of everyScenario) {
                const report = reportOf(entries(), { interrupted: true });

                expect(report.beforeWrite).toHaveLength(1);
                expect(report.beforeWrite[0]?.stream).toBe('stdout');
                expect(report.beforeWrite[0]?.text).toContain(
                    `Verdict: ${report.file.runOutcome.status} (exit ${report.exitCode})`
                );
                expect(report.beforeWrite[0]?.text).toContain(report.verdictPath);
            }
        });

        it('keeps the child tail, the abort cue and the interrupt line out of beforeWrite', () => {
            const report = reportOf(noFacetedGradeable(), { interrupted: true });
            const before = report.beforeWrite.map(line => line.text);

            const cue = report.file.runOutcome.couldNotEvaluate ?? '';

            expect(cue).not.toBe('');
            expect(before.join('\n')).not.toContain(CHILD_OUTPUT);
            expect(before).not.toContain(cue);
            expect(before).not.toContain(
                interruptedAfterReadingsLine(report.file.cases.length)
            );
        });

        it('leaves afterWrite empty for a clean run with nothing to add', () => {
            expect(reportOf(cleanRun()).afterWrite).toEqual([]);
        });
    });

    describe('a run that could not measure facet breadth', () => {
        for (const [cause, entries] of breadthCauses) {
            describe(cause, () => {
                it('exits 2 and records inconclusive in the file', () => {
                    const report = reportOf(entries());

                    expect(report.exitCode).toBe(2);
                    expect(report.file.runOutcome.status).toBe('inconclusive');
                    expect(report.file.runOutcome.exitCode).toBe(2);
                });

                it('keeps the true bounds verdict beside it in the file', () => {
                    expect(reportOf(entries()).file.result.verdict).toBe('pass');
                });

                it('writes the reason into the file, so the file alone is enough', () => {
                    const report = reportOf(entries());
                    const reason = facetBreadthAbort(report.file.cases);

                    expect(reason).toBeDefined();
                    expect(report.file.runOutcome.couldNotEvaluate).toBe(reason);
                });

                it('ends the summary with the status the run exits with, not the bounds verdict', () => {
                    const text = reportOf(entries()).beforeWrite[0]?.text ?? '';
                    const lastLine = text.trimEnd().split('\n').at(-1);

                    expect(lastLine).toBe(
                        'Verdict: inconclusive (exit 2) -- bounds verdict pass, but this run could not measure facet breadth'
                    );
                    expect(text).toContain('Could not evaluate:');
                });

                it('emits the cue on stderr after the write', () => {
                    const report = reportOf(entries());
                    const cue = report.file.runOutcome.couldNotEvaluate;

                    expect(cue).toBeDefined();
                    expect(stderrTexts(report.afterWrite)).toContain(cue);
                });
            });
        }

        it('still exits 1 when the bounds found a violation as well', () => {
            const report = reportOf(violationAndCollapse());

            expect(report.exitCode).toBe(1);
            expect(report.file.runOutcome).toMatchObject({
                exitCode: 1,
                status: 'violation'
            });
            // The unmeasurability is recorded and announced even though it did not decide.
            expect(report.file.runOutcome.couldNotEvaluate).toContain('one facet');
            expect(stderrTexts(report.afterWrite)).toContain(
                report.file.runOutcome.couldNotEvaluate
            );
        });

        it('does not exit 1 on a violation alone without saying a breadth cue', () => {
            const report = reportOf(violationOnly());

            expect(report.exitCode).toBe(1);
            expect(report.file.runOutcome.couldNotEvaluate).toBeUndefined();
        });
    });

    describe('the child process output', () => {
        const tail = `API process output (redacted):\n${CHILD_OUTPUT}`;

        it('is emitted on stderr when the bounds verdict is not pass', () => {
            const report = reportOf(violationOnly());

            expect(report.file.result.verdict).toBe('fail');
            expect(stderrTexts(report.afterWrite)).toContain(tail);
        });

        it('is emitted when the verdict is inconclusive', () => {
            const report = reportOf([lost(429)]);

            expect(report.file.result.verdict).toBe('inconclusive');
            expect(stderrTexts(report.afterWrite)).toContain(tail);
        });

        it('is emitted when only a breadth abort fired and the verdict is pass', () => {
            const report = reportOf(noFacetedGradeable());

            expect(report.file.result.verdict).toBe('pass');
            expect(stderrTexts(report.afterWrite)).toContain(tail);
        });

        it('is withheld on a clean pass', () => {
            expect(stderrTexts(reportOf(cleanRun()).afterWrite)).not.toContain(tail);
        });

        it('never appears when no child was spawned, however the run went', () => {
            for (const [, entries] of everyScenario) {
                const report = reportOf(entries(), { childOutput: undefined });
                const everything = [...report.beforeWrite, ...report.afterWrite]
                    .map(line => line.text)
                    .join('\n');

                expect(everything).not.toContain('API process output');
            }
        });

        it('comes before the breadth-abort cue', () => {
            const report = reportOf(noFacetedGradeable());
            const texts = report.afterWrite.map(line => line.text);

            expect(texts).toEqual([tail, report.file.runOutcome.couldNotEvaluate]);
        });
    });

    describe('the interrupt line', () => {
        it('is last in afterWrite, on stdout, after everything else', () => {
            const report = reportOf(noFacetedGradeable(), { interrupted: true });

            expect(report.afterWrite).toHaveLength(3);
            expect(report.afterWrite.at(-1)).toEqual({
                stream: 'stdout',
                text: interruptedAfterReadingsLine(report.file.cases.length)
            });
        });

        it('is last for a violating run with a child tail too', () => {
            const report = reportOf(violationAndCollapse(), { interrupted: true });

            expect(report.afterWrite.at(-1)?.text).toBe(
                interruptedAfterReadingsLine(report.file.cases.length)
            );
        });

        it('is the only line afterwards on an otherwise clean run', () => {
            const report = reportOf(cleanRun(), { interrupted: true });

            expect(report.afterWrite).toEqual([
                {
                    stream: 'stdout',
                    text: interruptedAfterReadingsLine(report.file.cases.length)
                }
            ]);
        });

        it('is absent when the run was not interrupted', () => {
            for (const [, entries] of everyScenario) {
                const texts = reportOf(entries()).afterWrite.map(line => line.text);

                expect(texts).not.toContain(interruptedAfterReadingsLine(12));
                expect(texts.join('\n')).not.toContain('Interrupted during cleanup');
            }
        });

        it('does not change the status the run earned', () => {
            for (const [, entries] of everyScenario) {
                expect(reportOf(entries(), { interrupted: true }).exitCode).toBe(
                    reportOf(entries(), { interrupted: false }).exitCode
                );
            }
        });
    });

    describe('determinism', () => {
        it('returns deeply equal results for the same input', () => {
            for (const [, entries] of everyScenario) {
                const input = inputFor(entries(), { interrupted: true });

                expect(reportFor(input)).toEqual(reportFor(input));
            }
        });

        it('takes finishedAt from the input rather than the clock', () => {
            const report = reportOf(cleanRun(), {
                finishedAt: '2030-01-02T03:04:05.000Z'
            });

            expect(report.file.finishedAt).toBe('2030-01-02T03:04:05.000Z');
        });
    });

    it('carries the inputs it was given into the file unchanged', () => {
        const input = inputFor(cleanRun());
        const { file } = reportFor(input);

        expect(file).toMatchObject({
            baseUrl: input.baseUrl,
            card: input.card,
            corpusVersion: input.corpusVersion,
            finishedAt: input.finishedAt,
            runs: input.runs,
            stackName: input.stackName,
            startedAt: input.startedAt
        });
        expect(file.cases).toBe(input.cases);
    });
});

describe('verdictPathFor', () => {
    it('is derived from startedAt alone and sits in the verification directory', () => {
        const path = verdictPathFor('2026-12-08T00:00:00.000Z');

        expect(path.endsWith('/.verification/live-2026-12-08T00:00:00.000Z.json')).toBe(
            true
        );
        expect(path).toBe(verdictPathFor('2026-12-08T00:00:00.000Z'));
    });

    it('is the path reportFor returns', () => {
        expect(reportOf(cleanRun()).verdictPath).toBe(
            verdictPathFor('2026-12-08T00:00:00.000Z')
        );
    });
});

describe('writeFailureLine', () => {
    it('names the path and the failure', () => {
        expect(writeFailureLine('/x/live.json', 'Error: EACCES')).toBe(
            'The verdict file could not be written to /x/live.json. Error: EACCES'
        );
    });
});
