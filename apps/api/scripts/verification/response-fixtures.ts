import type { ReadingResponse } from '../../src/readings/contracts';

/**
 * Typed and compiled on purpose: tsconfig excludes `*.test.ts`, so a fixture declared in a
 * test file is checked by nothing. Here, drift from `ReadingResponse` fails `build-types`.
 */

const position = {
    cardIndex: 0,
    cardName: 'The Fool',
    position: 'Present',
    reversed: false,
    text: 'A new beginning.'
};

const baseMetadata = {
    composerMode: 'enabled' as const,
    itemCount: 1,
    mode: 'bedrock' as const
};

export const facetedReading: ReadingResponse = {
    readingId: 'fixture-faceted',
    spread: 'single',
    summary: 'A hopeful opening.',
    positions: [position],
    facets: [
        { id: 'work', label: 'Work', text: 'Take the offer slowly.' },
        { id: 'money', label: 'Money', text: 'Hold your reserves.' },
        { id: 'self', label: 'Self', text: 'Trust your pace.' }
    ],
    citations: [],
    metadata: {
        ...baseMetadata,
        intentFacetCount: 3,
        intentMode: 'faceted'
    }
};

export const fullCollapseReading: ReadingResponse = {
    readingId: 'fixture-full-collapse',
    spread: 'single',
    summary: 'One paragraph holding the summary and every concern.',
    positions: [position],
    citations: [],
    metadata: {
        ...baseMetadata,
        intentFacetCount: 3,
        intentFallback: true,
        intentMode: 'faceted'
    }
};

export const partialCollapseReading: ReadingResponse = {
    readingId: 'fixture-partial-collapse',
    spread: 'single',
    summary: 'A hopeful opening.',
    positions: [position],
    facets: [
        { id: 'work', label: 'Work', text: 'Take the offer slowly.' },
        { id: 'money', label: 'Money', text: 'Hold your reserves.' }
    ],
    citations: [],
    metadata: {
        ...baseMetadata,
        intentFacetCount: 3,
        intentMode: 'faceted'
    }
};

export const failOpenReading: ReadingResponse = {
    readingId: 'fixture-fail-open',
    spread: 'single',
    summary: 'A hopeful opening.',
    positions: [position],
    citations: [],
    metadata: {
        ...baseMetadata,
        intentFallback: true,
        intentMode: 'guidance'
    }
};

export const guidanceReading: ReadingResponse = {
    readingId: 'fixture-guidance',
    spread: 'single',
    summary: 'A hopeful opening.',
    positions: [position],
    citations: [],
    metadata: {
        ...baseMetadata,
        intentFacetCount: 0,
        intentMode: 'guidance'
    }
};

export const wildcardReading: ReadingResponse = {
    readingId: 'fixture-wildcard',
    spread: 'single',
    summary: 'The unseen speaks.',
    positions: [position],
    citations: [],
    metadata: {
        ...baseMetadata,
        intentFacetCount: 0,
        intentMode: 'wildcard'
    }
};

/**
 * A faceted reading as the live API returns it: `metadata.modelId` is the inference profile
 * ARN, which embeds the AWS account id. The id here is the deliberately fake `123456789012`.
 */
export const facetedReadingWithProfileArn: ReadingResponse = {
    ...facetedReading,
    readingId: 'fixture-faceted-profile-arn',
    metadata: {
        ...facetedReading.metadata,
        modelId:
            'arn:aws:bedrock:us-east-2:123456789012:application-inference-profile/abc123'
    }
};

/**
 * A partial collapse whose surviving facet text carries the inference profile ARN. Nothing in
 * the live chain should put it there -- the generation prompt forbids naming machinery -- but
 * the verdict file reproduces facet text for a case that did not grade `ok`, and this fixture
 * is what pins the redaction sweep to that new depth. The id is the fake `123456789012`.
 */
export const partialCollapseReadingWithArnInFacetText: ReadingResponse = {
    ...partialCollapseReading,
    readingId: 'fixture-partial-collapse-arn-in-facet-text',
    facets: [
        {
            id: 'work',
            label: 'Work',
            text: 'Take the offer slowly, says arn:aws:bedrock:us-east-2:123456789012:application-inference-profile/abc123.'
        },
        { id: 'money', label: 'Money', text: 'Hold your reserves.' }
    ]
};
