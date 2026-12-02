export class ReadingNotFoundError extends Error {
    readonly code = 'READING_NOT_FOUND';
    readonly status = 404;

    constructor(message = 'Reading not found.') {
        super(message);
        this.name = 'ReadingNotFoundError';
    }
}
