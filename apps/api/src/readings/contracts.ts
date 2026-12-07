import type { IntentMode } from '../intent/contracts';

export type ReadingItem = {
    cardIndex: number;
    cardName: string;
    position: string;
    reversed: boolean;
};

export type ReadingRequest = {
    spread: string;
    items: ReadingItem[];
    question?: string;
};

export type ReadingPositionResponse = {
    cardIndex: number;
    cardName: string;
    position: string;
    reversed: boolean;
    text: string;
};

export type ReadingCitation = {
    sourceId: string;
    text: string;
    metadata: Record<string, unknown>;
};

export type ComposerResponseMetadata = {
    composerMode: 'disabled' | 'enabled';
    corpusVersion?: string;
    namedPairCount?: number;
    wholeSpreadCount?: number;
};

/** One answered concern of a faceted reading, in the order the question raised them. */
export type ReadingFacet = {
    id: string;
    label: string;
    text: string;
};

export type ReadingResponse = {
    readingId: string;
    spread: string;
    summary: string;
    positions: ReadingPositionResponse[];
    /** Present only for a faceted single-card reading that produced at least one line. */
    facets?: ReadingFacet[];
    citations: ReadingCitation[];
    /**
     * Every intent field is optional: this metadata is shared by Celtic Cross, schema 1,
     * and local mode, and is read back from every reading already in DynamoDB.
     */
    metadata: ComposerResponseMetadata & {
        mode: 'local' | 'bedrock';
        itemCount: number;
        modelId?: string;
        intentMode?: IntentMode;
        intentFacetCount?: number;
        intentFallback?: true;
    };
};

export type GeneratedReading = {
    text: string;
    citations: ReadingCitation[];
    mode: 'local' | 'bedrock';
    modelId?: string;
};

export type ReadingValidationResult =
    | {
          ok: true;
          value: ReadingRequest;
      }
    | {
          ok: false;
          errors: string[];
      };
