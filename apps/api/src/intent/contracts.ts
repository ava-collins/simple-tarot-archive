import {
    INTENT_DOMAINS,
    INTENT_MODES,
    INTENT_SCHEMA_VERSION,
    INTENT_TIME_HORIZONS
} from './constants';

export type IntentMode = (typeof INTENT_MODES)[number];
export type IntentDomain = (typeof INTENT_DOMAINS)[number];
export type IntentTimeHorizon = (typeof INTENT_TIME_HORIZONS)[number];

export type IntentFacet = {
    id: string;
    label: string;
    concern: string;
};

export type IntentAnalysis = {
    schemaVersion: typeof INTENT_SCHEMA_VERSION;
    mode: IntentMode;
    facets: IntentFacet[];
    domains: IntentDomain[];
    timeHorizon: IntentTimeHorizon;
};

export type IntentValidationResult =
    | { ok: true; value: IntentAnalysis }
    | { ok: false; reason: string };
