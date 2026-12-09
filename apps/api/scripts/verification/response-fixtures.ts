import type { ReadingResponse } from '../../src/readings/contracts';
import type { CardGrounding } from './contracts';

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

/**
 * The card's own words, as a run's preflight reads them from the active bundle: the title
 * and the orientation keyword list. Not the single-card themes — those are keyed on arcana,
 * suit, number, and element, so they are shared by every card with the same trait and ground
 * nothing about *this* card.
 */
export const fixtureGrounding: CardGrounding = {
    vocabulary: ['The First Lantern', 'new beginnings', 'spontaneity']
};

/** Every facet line is two sentences and works from a word the card supplied. */
export const groundedFacetedReading: ReadingResponse = {
    readingId: 'fixture-grounded',
    spread: 'single',
    summary: 'An opening the card frames as a step into the unknown.',
    positions: [position],
    facets: [
        {
            id: 'work',
            label: 'Work',
            text: "This card's spontaneity leans toward saying yes. Treat the leap as a beginning you can still steer."
        },
        {
            id: 'money',
            label: 'Money',
            text: 'That same spontaneity is a risk where the salary is concerned. Price the move before the offer decides it for you.'
        },
        {
            id: 'self',
            label: 'Self',
            text: 'Beginnings ask something of the people around you as well. Say what the distance may cost before it arrives.'
        }
    ],
    citations: [],
    metadata: {
        ...baseMetadata,
        intentFacetCount: 3,
        intentMode: 'faceted'
    }
};

/**
 * Two sentences per line and not one word of the card in any of them — the measured defect:
 * the querent's concern restated with a hedging clause attached.
 */
export const ungroundedFacetedReading: ReadingResponse = {
    readingId: 'fixture-ungrounded',
    spread: 'single',
    summary: 'An opening the card frames as a step into the unknown.',
    positions: [position],
    facets: [
        {
            id: 'work',
            label: 'Work',
            text: 'Whether to take the role may call for careful thought. Weigh what you want against what you would leave.'
        },
        {
            id: 'money',
            label: 'Money',
            text: 'Affording the move may need a thorough review of your costs. Check that the salary covers them.'
        },
        {
            id: 'self',
            label: 'Self',
            text: 'The distance could strain your relationship. Open and honest talk may help.'
        }
    ],
    citations: [],
    metadata: {
        ...baseMetadata,
        intentFacetCount: 3,
        intentMode: 'faceted'
    }
};

/** Grounded, but one sentence per line where the prompt asks for two to three. */
export const thinFacetedReading: ReadingResponse = {
    ...groundedFacetedReading,
    readingId: 'fixture-thin',
    facets: [
        { id: 'work', label: 'Work', text: "The card's spontaneity leans toward yes." },
        { id: 'money', label: 'Money', text: 'Spontaneity is a risk with money.' },
        { id: 'self', label: 'Self', text: 'Beginnings ask something of others too.' }
    ]
};
