export type ReadingEntryKey = {
    createdAt: string;
    readingId: string;
};

const ENTRY_SEPARATOR = '#';
const URL_SAFE_TOKEN = /^[A-Za-z0-9_-]+$/;

const isCanonicalIsoTimestamp = (value: string): boolean => {
    const date = new Date(value);

    return !Number.isNaN(date.getTime()) && date.toISOString() === value;
};

/**
 * Opaque, URL-safe id for one saved reading: the reading's sort-key suffix
 * (`<createdAt>#<readingId>`) as base64url. Only the API encodes or decodes it.
 */
export const encodeReadingEntryId = ({ createdAt, readingId }: ReadingEntryKey): string =>
    Buffer.from(`${createdAt}${ENTRY_SEPARATOR}${readingId}`, 'utf8').toString('base64url');

export const decodeReadingEntryId = (entryId: string): ReadingEntryKey | null => {
    if (!URL_SAFE_TOKEN.test(entryId)) {
        return null;
    }

    const decoded = Buffer.from(entryId, 'base64url').toString('utf8');
    const separatorIndex = decoded.indexOf(ENTRY_SEPARATOR);

    if (separatorIndex < 0) {
        return null;
    }

    const createdAt = decoded.slice(0, separatorIndex);
    const readingId = decoded.slice(separatorIndex + 1);

    if (!isCanonicalIsoTimestamp(createdAt) || !URL_SAFE_TOKEN.test(readingId)) {
        return null;
    }

    return { createdAt, readingId };
};
