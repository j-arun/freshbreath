/**
 * Approximate Gemini API token & cost estimator in Indian Rupees (INR).
 * Uses published global API pricing and current USD -> INR conversion (~₹92.40).
 */

export const USD_TO_INR = 92.4;

export interface ModelPricingProfile {
  id: string;
  label: string;
  inputPer1MUsd: number;
  outputPer1MUsd: number;
  cacheReadPer1MUsd: number;
  note: string;
}

const GEMINI_4_HYDROGEN: ModelPricingProfile = {
  id: 'gemini-4-hydrogen',
  label: 'Gemini 4 Hydrogen',
  inputPer1MUsd: 1.5,
  outputPer1MUsd: 7.5,
  cacheReadPer1MUsd: 0.075,
  note: 'Thinking/reasoning tokens are billed at the output rate.',
};

const GEMINI_35_FLASH_LITE: ModelPricingProfile = {
  id: 'gemini-3.5-flash-lite',
  label: 'Gemini 3.5 Flash-Lite',
  inputPer1MUsd: 0.3,
  outputPer1MUsd: 2.5,
  cacheReadPer1MUsd: 0.03,
  note: 'Budget-friendly tier; thinking tokens are billed at the output rate.',
};

const GEMINI_25_PRO_LIKE: ModelPricingProfile = {
  id: 'gemini-pro',
  label: 'Gemini Pro Tier',
  inputPer1MUsd: 1.25,
  outputPer1MUsd: 10.0,
  cacheReadPer1MUsd: 0.125,
  note: 'High-reasoning tier (prompts up to 200k tokens).',
};

const CLAUDE_FABLE_ESTIMATE: ModelPricingProfile = {
  id: 'claude',
  label: 'Claude (External / Fable)',
  inputPer1MUsd: 3.0,
  outputPer1MUsd: 15.0,
  cacheReadPer1MUsd: 0.3,
  note: 'Approximate reference estimate; check your provider billing.',
};

// Paid Google Search Grounding (when over free daily/monthly quota):
// Typical billed rate ~$14–$35 per 1,000 queries; a trip/live prompt runs ~1–4 queries.
const GROUNDING_COST_PER_QUERY_LOW_USD = 0.014;
const GROUNDING_COST_PER_QUERY_HIGH_USD = 0.035;

export function resolveModelPricing(modelId?: string, provider?: string): ModelPricingProfile {
  const m = (modelId || '').toLowerCase();
  const p = (provider || '').toLowerCase();

  if (p === 'claude' || p === 'fable' || m.includes('claude') || m.includes('fable')) {
    return CLAUDE_FABLE_ESTIMATE;
  }
  if (m.includes('flash-lite') || m.includes('flash')) {
    return GEMINI_35_FLASH_LITE;
  }
  if (m.includes('pro')) {
    return GEMINI_25_PRO_LIKE;
  }
  return GEMINI_4_HYDROGEN;
}

export function estimateTokensFromText(text: string): number {
  const len = text.trim().length;
  if (len <= 0) return 0;
  return Math.max(1, Math.ceil(len / 4));
}

export function formatInr(amount: number): string {
  if (amount < 1) return `₹${amount.toFixed(2)}`;
  if (amount < 10) return `₹${amount.toFixed(1)}`;
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export function formatInrRange(low: number, high: number): string {
  const l = formatInr(low);
  const h = formatInr(high);
  return l === h ? l : `${l} – ${h}`;
}

export interface RunCostEstimate {
  profile: ModelPricingProfile;
  inputTokens: number;
  inputTokensExact: boolean;
  outputTokensLow: number;
  outputTokensHigh: number;
  outputTokensExact: boolean;
  thinkingTokensLow: number;
  thinkingTokensHigh: number;
  tokenOnlyInrLow: number;
  tokenOnlyInrHigh: number;
  groundingInrLow: number;
  groundingInrHigh: number;
  singleRunInrLow: number;
  singleRunInrHigh: number;
  rebuildInrLow: number;
  rebuildInrHigh: number;
  totalWith1ChangeInrLow: number;
  totalWith1ChangeInrHigh: number;
  totalWith2ChangesInrLow: number;
  totalWith2ChangesInrHigh: number;
  totalWith3ChangesInrLow: number;
  totalWith3ChangesInrHigh: number;
  useSearchGrounding: boolean;
  isTripBlueprint: boolean;
}

export interface EstimateRunCostParams {
  promptText?: string;
  responseText?: string;
  recordedInputTokens?: number;
  recordedOutputTokens?: number;
  tokensEstimated?: boolean;
  modelId?: string;
  provider?: string;
  useSearchGrounding?: boolean;
  templateId?: string;
}

export function estimateRunCostInr({
  promptText = '',
  responseText = '',
  recordedInputTokens,
  recordedOutputTokens,
  tokensEstimated,
  modelId,
  provider,
  useSearchGrounding = true,
  templateId,
}: EstimateRunCostParams): RunCostEstimate {
  const profile = resolveModelPricing(modelId, provider);
  const isTripBlueprint =
    templateId === 'trips' ||
    /TRIPS\s*v[23]|===\s*STAY:|===\s*PLAN:\s*Plan\s*A/i.test(promptText + responseText);

  const hasExactInput =
    typeof recordedInputTokens === 'number' &&
    recordedInputTokens > 0 &&
    tokensEstimated === false;
  const hasExactOutput =
    typeof recordedOutputTokens === 'number' &&
    recordedOutputTokens > 0 &&
    tokensEstimated === false;

  // Input tokens
  const measuredPromptTokens = estimateTokensFromText(promptText);
  const inputTokens =
    typeof recordedInputTokens === 'number' && recordedInputTokens > 0
      ? recordedInputTokens
      : measuredPromptTokens > 0
        ? measuredPromptTokens
        : isTripBlueprint
          ? 3800
          : 1800;

  // Thinking / reasoning tokens are billed at output rate (typical for structured trip plans)
  const thinkingTokensLow = hasExactOutput ? 0 : isTripBlueprint ? 1500 : 600;
  const thinkingTokensHigh = hasExactOutput ? 0 : isTripBlueprint ? 3000 : 1600;

  // Output tokens
  const measuredResponseTokens = estimateTokensFromText(responseText);
  let outputTokensLow: number;
  let outputTokensHigh: number;
  if (typeof recordedOutputTokens === 'number' && recordedOutputTokens > 0) {
    outputTokensLow = recordedOutputTokens;
    outputTokensHigh = recordedOutputTokens;
  } else if (measuredResponseTokens > 0) {
    outputTokensLow = measuredResponseTokens + thinkingTokensLow;
    outputTokensHigh = measuredResponseTokens + thinkingTokensHigh;
  } else if (isTripBlueprint) {
    // Full Trips v3 output (Alerts + 3 Transit cards w/ options + Stays + Plan A/B + Explore + Links)
    outputTokensLow = 3800 + thinkingTokensLow;
    outputTokensHigh = 5500 + thinkingTokensHigh;
  } else {
    outputTokensLow = 1400 + thinkingTokensLow;
    outputTokensHigh = 2600 + thinkingTokensHigh;
  }

  const inputUsd = (inputTokens / 1_000_000) * profile.inputPer1MUsd;
  const outputUsdLow = (outputTokensLow / 1_000_000) * profile.outputPer1MUsd;
  const outputUsdHigh = (outputTokensHigh / 1_000_000) * profile.outputPer1MUsd;

  const tokenOnlyInrLow = (inputUsd + outputUsdLow) * USD_TO_INR;
  const tokenOnlyInrHigh = (inputUsd + outputUsdHigh) * USD_TO_INR;

  // Paid Google Search grounding add-on (when beyond free daily/monthly quota)
  const queriesLow = useSearchGrounding ? (isTripBlueprint ? 1 : 1) : 0;
  const queriesHigh = useSearchGrounding ? (isTripBlueprint ? 4 : 2) : 0;
  const groundingInrLow = queriesLow * GROUNDING_COST_PER_QUERY_LOW_USD * USD_TO_INR;
  const groundingInrHigh = queriesHigh * GROUNDING_COST_PER_QUERY_HIGH_USD * USD_TO_INR;

  const singleRunInrLow = tokenOnlyInrLow;
  const singleRunInrHigh = tokenOnlyInrHigh + groundingInrHigh;

  // Targeted itinerary change / starred-hotel rebuild is typically ~65–80% of a full build
  const rebuildFactorLow = isTripBlueprint ? 0.65 : 0.7;
  const rebuildFactorHigh = isTripBlueprint ? 0.85 : 0.9;
  const rebuildInrLow = tokenOnlyInrLow * rebuildFactorLow;
  const rebuildInrHigh = (tokenOnlyInrHigh + groundingInrHigh * 0.5) * rebuildFactorHigh;

  return {
    profile,
    inputTokens,
    inputTokensExact: hasExactInput,
    outputTokensLow,
    outputTokensHigh,
    outputTokensExact: hasExactOutput,
    thinkingTokensLow,
    thinkingTokensHigh,
    tokenOnlyInrLow,
    tokenOnlyInrHigh,
    groundingInrLow,
    groundingInrHigh,
    singleRunInrLow,
    singleRunInrHigh,
    rebuildInrLow,
    rebuildInrHigh,
    totalWith1ChangeInrLow: singleRunInrLow + rebuildInrLow,
    totalWith1ChangeInrHigh: singleRunInrHigh + rebuildInrHigh,
    totalWith2ChangesInrLow: singleRunInrLow + rebuildInrLow * 2,
    totalWith2ChangesInrHigh: singleRunInrHigh + rebuildInrHigh * 2,
    totalWith3ChangesInrLow: singleRunInrLow + rebuildInrLow * 3,
    totalWith3ChangesInrHigh: singleRunInrHigh + rebuildInrHigh * 3,
    useSearchGrounding,
    isTripBlueprint,
  };
}
