import { describe, expect, it } from 'vitest';
import { MAX_QUESTION_CHARACTERS } from '../intent/constants';
import { validateReadingRequest } from './validation';

const singleCardRequestWith = (question: string) => ({
    spread: 'single_card',
    items: [
        {
            cardIndex: 0,
            cardName: 'Fool',
            position: 'guidance',
            reversed: false
        }
    ],
    question
});

describe('validateReadingRequest', () => {
    it('returns a typed reading request for valid input', () => {
        const result = validateReadingRequest({
            spread: 'celtic_cross',
            items: [
                {
                    cardIndex: 0,
                    cardName: 'Fool',
                    position: 'situation',
                    reversed: false
                }
            ],
            question: 'What should I understand right now?'
        });

        expect(result).toEqual({
            ok: true,
            value: {
                spread: 'celtic_cross',
                items: [
                    {
                        cardIndex: 0,
                        cardName: 'Fool',
                        position: 'situation',
                        reversed: false
                    }
                ],
                question: 'What should I understand right now?'
            }
        });
    });

    it('returns validation errors when required reading fields are missing', () => {
        const result = validateReadingRequest({
            spread: '',
            items: [
                {
                    cardIndex: '0',
                    cardName: '',
                    position: '',
                    reversed: 'false'
                }
            ],
            question: 42
        });

        expect(result).toEqual({
            ok: false,
            errors: [
                'spread must be a non-empty string',
                'items[0].cardIndex must be a number',
                'items[0].cardName must be a non-empty string',
                'items[0].position must be a non-empty string',
                'items[0].reversed must be a boolean',
                'question must be a string when provided'
            ]
        });
    });

    it('accepts a question of exactly MAX_QUESTION_CHARACTERS', () => {
        const result = validateReadingRequest(
            singleCardRequestWith('q'.repeat(MAX_QUESTION_CHARACTERS))
        );

        expect(result.ok).toBe(true);
    });

    it('rejects a question longer than MAX_QUESTION_CHARACTERS', () => {
        const result = validateReadingRequest(
            singleCardRequestWith('q'.repeat(MAX_QUESTION_CHARACTERS + 1))
        );

        expect(result).toEqual({
            ok: false,
            errors: [
                `question must be at most ${MAX_QUESTION_CHARACTERS} characters`
            ]
        });
    });

    it('counts question length in UTF-16 code units', () => {
        // Each astral-plane emoji is one code point but two UTF-16 code units, so 501 of
        // them is 1002 units: over the cap even though it is 501 characters to a reader.
        const question = '\u{1f52e}'.repeat(MAX_QUESTION_CHARACTERS / 2 + 1);

        expect(question.length).toBe(MAX_QUESTION_CHARACTERS + 2);

        const result = validateReadingRequest(singleCardRequestWith(question));

        expect(result).toEqual({
            ok: false,
            errors: [
                `question must be at most ${MAX_QUESTION_CHARACTERS} characters`
            ]
        });
    });

    it('measures the question cap against the value it stores', () => {
        // The accepted request stores the trimmed question, so the cap must bound that
        // same string: a full-length question typed with a trailing newline is 1,000
        // characters to the model, not 1,001.
        const result = validateReadingRequest(
            singleCardRequestWith(`${'q'.repeat(MAX_QUESTION_CHARACTERS)}\n`)
        );

        expect(result.ok).toBe(true);
    });

    it('rejects a question over the cap even when padded with whitespace', () => {
        const result = validateReadingRequest(
            singleCardRequestWith(`  ${'q'.repeat(MAX_QUESTION_CHARACTERS + 1)}  `)
        );

        expect(result).toEqual({
            ok: false,
            errors: [
                `question must be at most ${MAX_QUESTION_CHARACTERS} characters`
            ]
        });
    });

    it('requires at least one reading item', () => {
        const result = validateReadingRequest({
            spread: 'celtic_cross',
            items: []
        });

        expect(result).toEqual({
            ok: false,
            errors: ['items must include at least one card']
        });
    });
});
