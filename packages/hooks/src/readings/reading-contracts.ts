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

export type ReadingCitation = {
    sourceId: string;
    text: string;
    metadata: Record<string, unknown>;
};

export type ReadingPositionResponse = ReadingItem & {
    text: string;
};

/**
 * Mirrors the API's `IntentMode`. Duplicated rather than imported: this package has no
 * dependency on `apps/api`, as the rest of this file's narrowed duplicates show.
 */
export type IntentMode = 'guidance' | 'faceted' | 'wildcard';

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
    metadata: {
        mode: 'local' | 'bedrock';
        itemCount: number;
        modelId?: string;
        intentMode?: IntentMode;
        intentFacetCount?: number;
        intentFallback?: true;
    };
};

export type ReadingHistoryItem = {
    createdAt: string;
    entryId: string;
    metadata: ReadingResponse['metadata'];
    question?: string;
    readingId: string;
    spread: string;
    summary: string;
};

export type ReadingDetailResponse = {
    createdAt: string;
    entryId: string;
    question?: string;
    reading: ReadingResponse;
};

export type ReadingHistoryResponse = {
    readings: ReadingHistoryItem[];
};
