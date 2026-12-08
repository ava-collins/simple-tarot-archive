export type ReadingSignal =
    | 'malformed'
    | 'full-collapse'
    | 'partial-collapse'
    | 'fail-open'
    | 'routing-drift'
    | 'ok';

/** `detail` is a fixed reason string, never request or reading content. */
export type Grade = { signal: ReadingSignal; detail?: string };
