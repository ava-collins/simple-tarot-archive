/**
 * Escapes a value that came from, or was derived from, the querent's own input before it is
 * placed in a prompt. Shared by the generation prompt builder and the intent prompt builder:
 * anything derived from untrusted input is itself untrusted.
 */
export const escapePromptData = (value: string): string =>
    value
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;');
