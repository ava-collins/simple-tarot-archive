import {
    INTENT_DOMAINS,
    INTENT_MODES,
    INTENT_SCHEMA_VERSION,
    INTENT_TIME_HORIZONS,
    MAX_FACET_CONCERN_CHARACTERS,
    MAX_FACET_LABEL_CHARACTERS,
    MAX_INTENT_FACETS,
    WILDCARD_INTENT_DOMAIN
} from './constants';
import type {
    IntentAnalysis,
    IntentDomain,
    IntentFacet,
    IntentMode,
    IntentTimeHorizon,
    IntentValidationResult
} from './contracts';

const FACET_REQUIRED_KEYS = ['concern', 'label'];
const FACET_OPTIONAL_KEYS = ['id'];
const ANALYSIS_REQUIRED_KEYS = ['domains', 'facets', 'mode', 'timeHorizon'];

const rejected = (reason: string): IntentValidationResult => ({
    ok: false,
    reason
});

const isRecord = (input: unknown): input is Record<string, unknown> =>
    typeof input === 'object' && input !== null && !Array.isArray(input);

const isNonEmptyString = (input: unknown): input is string =>
    typeof input === 'string' && input.trim().length > 0;

const unexpectedKeyIn = (
    value: Record<string, unknown>,
    required: string[],
    optional: string[]
): string | undefined => {
    const allowed = new Set([...required, ...optional]);
    const unexpected = Object.keys(value).find(key => !allowed.has(key));
    const missing = required.find(key => !(key in value));

    if (unexpected !== undefined) {
        // The key name itself is model-supplied, so it never enters the reason: reasons are
        // logged, and logs are aggregate-only. Stage 2's trace carries the raw output for
        // anyone who needs to know which key it was.
        return 'an unexpected key';
    }

    return missing === undefined ? undefined : `missing key "${missing}"`;
};

const parsedJson = (modelText: string): unknown => {
    try {
        return JSON.parse(modelText.trim()) as unknown;
    } catch {
        return undefined;
    }
};

type FacetResult =
    | { ok: true; facet: IntentFacet }
    | { ok: false; reason: string };

const facetAt = (input: unknown, index: number): FacetResult => {
    const position = index + 1;

    if (!isRecord(input)) {
        return { ok: false, reason: `facet ${position} is not an object` };
    }

    const keyProblem = unexpectedKeyIn(
        input,
        FACET_REQUIRED_KEYS,
        FACET_OPTIONAL_KEYS
    );

    if (keyProblem !== undefined) {
        return { ok: false, reason: `facet ${position} has ${keyProblem}` };
    }

    if (!isNonEmptyString(input.label)) {
        return { ok: false, reason: `facet ${position} has a blank label` };
    }

    if (!isNonEmptyString(input.concern)) {
        return { ok: false, reason: `facet ${position} has a blank concern` };
    }

    if (input.label.trim().length > MAX_FACET_LABEL_CHARACTERS) {
        return {
            ok: false,
            reason: `facet ${position} has a label over ${MAX_FACET_LABEL_CHARACTERS} characters`
        };
    }

    if (input.concern.trim().length > MAX_FACET_CONCERN_CHARACTERS) {
        return {
            ok: false,
            reason: `facet ${position} has a concern over ${MAX_FACET_CONCERN_CHARACTERS} characters`
        };
    }

    return {
        ok: true,
        facet: {
            concern: input.concern.trim(),
            // The model's own id is discarded: order is the only identity we trust.
            id: `facet-${position}`,
            label: input.label.trim()
        }
    };
};

const facetsFrom = (
    input: unknown
): { ok: true; facets: IntentFacet[] } | { ok: false; reason: string } => {
    if (!Array.isArray(input)) {
        return { ok: false, reason: 'facets is not an array' };
    }

    if (input.length > MAX_INTENT_FACETS) {
        return {
            ok: false,
            reason: `facets has ${input.length} entries, more than the ${MAX_INTENT_FACETS} allowed`
        };
    }

    const facets: IntentFacet[] = [];

    for (const [index, entry] of input.entries()) {
        const result = facetAt(entry, index);

        if (!result.ok) {
            return result;
        }

        facets.push(result.facet);
    }

    return { ok: true, facets };
};

const domainsFrom = (
    input: unknown
): { ok: true; domains: IntentDomain[] } | { ok: false; reason: string } => {
    if (!Array.isArray(input)) {
        return { ok: false, reason: 'domains is not an array' };
    }

    const allowed = new Set<string>(INTENT_DOMAINS);
    const seen = new Set<string>();
    const domains: IntentDomain[] = [];

    for (const entry of input) {
        if (typeof entry !== 'string' || !allowed.has(entry)) {
            return { ok: false, reason: 'domains holds an unknown value' };
        }

        if (seen.has(entry)) {
            return { ok: false, reason: `domains repeats "${entry}"` };
        }

        seen.add(entry);
        domains.push(entry as IntentDomain);
    }

    return { ok: true, domains };
};

export function validateIntentAnalysis(
    modelText: string
): IntentValidationResult {
    const parsed = parsedJson(modelText);

    if (parsed === undefined) {
        return rejected('output is not a single JSON value');
    }

    if (!isRecord(parsed)) {
        return rejected('output is not a JSON object');
    }

    const keyProblem = unexpectedKeyIn(parsed, ANALYSIS_REQUIRED_KEYS, []);

    if (keyProblem !== undefined) {
        return rejected(`output has ${keyProblem}`);
    }

    if (
        typeof parsed.mode !== 'string' ||
        !(INTENT_MODES as readonly string[]).includes(parsed.mode)
    ) {
        return rejected('mode is not a supported value');
    }

    if (
        typeof parsed.timeHorizon !== 'string' ||
        !(INTENT_TIME_HORIZONS as readonly string[]).includes(parsed.timeHorizon)
    ) {
        return rejected('timeHorizon is not a supported value');
    }

    const facets = facetsFrom(parsed.facets);

    if (!facets.ok) {
        return rejected(facets.reason);
    }

    const domains = domainsFrom(parsed.domains);

    if (!domains.ok) {
        return rejected(domains.reason);
    }

    const mode = parsed.mode as IntentMode;

    if (mode === 'faceted' && facets.facets.length === 0) {
        return rejected('faceted mode supplied no facets');
    }

    // guidance and wildcard both describe a question with no enumerable concerns.
    if (mode !== 'faceted' && facets.facets.length > 0) {
        return rejected(`${mode} mode supplied facets`);
    }

    return {
        ok: true,
        value: {
            // Wildcard's domain follows from the mode by rule, so it is derived rather than
            // accepted: the model cannot get wrong what it was never asked to decide.
            domains:
                mode === 'wildcard'
                    ? [WILDCARD_INTENT_DOMAIN]
                    : domains.domains,
            facets: facets.facets,
            mode,
            schemaVersion: INTENT_SCHEMA_VERSION,
            timeHorizon: parsed.timeHorizon as IntentTimeHorizon
        }
    };
}
