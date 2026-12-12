import type { ModelCost, PriceSnapshot, Provider, TokenUsage } from "../tracing";

// Standard, global-endpoint USD prices verified against the official model pages
// on this date. Persist the resolved rates with every call so future price edits
// never rewrite the meaning of an older trace. Unknown models remain unpriced.
type TokenRates = [input: number, cachedInput: number, cacheWrite: number, output: number];
const prices: Record<string, TokenRates> = {
  "gpt-6.1-sol": [2, 0.1, 2.5, 10],
  "gpt-6-astra": [10, 1, 12.5, 50],
  "gpt-6-luna": [0.1, 0.01, 0.125, 0.5],
  "gpt-6-sol": [2, 0.2, 2.5, 10],
  // GPT-5.6 cache writes are 1.25x ordinary input. Sol's documented
  // promotional rates should be rechecked after November 21, 2026.
  "gpt-5.6-sol": [4, 0.4, 5, 20],
  "gpt-5.6-terra": [2, 0.2, 2.5, 12],
  "gpt-5.6-luna": [0.2, 0.02, 0.25, 1.2],
};

function unknown(reason: string, pricing: PriceSnapshot | null = null): ModelCost {
  return { status: "unknown", usd: null, inputUsd: null, cachedInputUsd: null, cacheWriteUsd: null, outputUsd: null, reason, pricing };
}

export function estimateCost(provider: Provider, model: string, usage: TokenUsage, serviceTier: string, requestedAt = new Date()): ModelCost {
  const pricing = provider === "google"
    ? geminiPricing(model, serviceTier, requestedAt)
    : provider === "openai" ? openAIPricing(model, serviceTier, usage.inputTokens) : null;
  if (!pricing) return unknown(`No verified price configured for ${provider}/${model} at tier ${serviceTier}.`);
  const { inputTokens: input, cachedInputTokens: cached, cacheWriteTokens: written, outputTokens: output } = usage;
  if (input === null || cached === null || written === null || output === null) return unknown("The provider did not report all billable token categories.", pricing);
  if (input < cached + written) return unknown("Provider cache counts exceed total input tokens.", pricing);
  const inputUsd = (input - cached - written) * pricing.inputPerMillion / 1_000_000;
  const cachedInputUsd = cached * pricing.cachedInputPerMillion / 1_000_000;
  const cacheWriteUsd = written * pricing.cacheWritePerMillion / 1_000_000;
  const outputUsd = output * pricing.outputPerMillion / 1_000_000;
  return { status: "estimated", usd: inputUsd + cachedInputUsd + cacheWriteUsd + outputUsd, inputUsd, cachedInputUsd, cacheWriteUsd, outputUsd, reason: null, pricing };
}

function geminiPricing(model: string, serviceTier: string, requestedAt: Date): PriceSnapshot | null {
  if (model !== "gemini-3.8-flash" || serviceTier !== "standard") return null;
  const promotional = requestedAt < new Date("2027-01-01T00:00:00Z");
  return {
    provider: "google", model, currency: "USD", serviceTier, longContext: false,
    inputPerMillion: promotional ? 0.75 : 1.5,
    cachedInputPerMillion: promotional ? 0.075 : 0.15,
    cacheWritePerMillion: 0,
    outputPerMillion: promotional ? 3.75 : 7.5,
    checkedAt: "2026-12-12",
    source: "https://aistudio.google.com/docs/models/gemini-3.8-flash#pricing",
  };
}

function openAIPricing(model: string, serviceTier: string, inputTokens: number | null): PriceSnapshot | null {
  const rates = Object.hasOwn(prices, model) ? prices[model] : undefined;
  const multiplier = ({ default: 1, flex: 0.5, priority: 2, fast: 2, ultrafast: 6 } as Record<string, number>)[serviceTier];
  if (!rates || typeof multiplier !== "number") return null;
  const longContext = (inputTokens ?? 0) > 272_000;
  return {
    provider: "openai", model, currency: "USD", serviceTier, longContext,
    inputPerMillion: rates[0] * multiplier * (longContext ? 2 : 1),
    cachedInputPerMillion: rates[1] * multiplier * (longContext ? 2 : 1),
    cacheWritePerMillion: rates[2] * multiplier * (longContext ? 2 : 1),
    outputPerMillion: rates[3] * multiplier * (longContext ? 1.5 : 1),
    checkedAt: "2026-10-18",
    source: `https://developers.openai.com/api/docs/models/${model}`,
  };
}

function count(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function normalizeGeminiUsage(raw: unknown): TokenUsage {
  const usage = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const inputTokens = count(usage.promptTokenCount);
  const candidateTokens = count(usage.candidatesTokenCount);
  const reasoningTokens = usage.thoughtsTokenCount === undefined && (inputTokens !== null || candidateTokens !== null)
    ? 0 : count(usage.thoughtsTokenCount);
  const outputTokens = candidateTokens !== null && reasoningTokens !== null ? candidateTokens + reasoningTokens : null;
  return {
    inputTokens, outputTokens, reasoningTokens,
    cachedInputTokens: usage.cachedContentTokenCount === undefined && inputTokens !== null ? 0 : count(usage.cachedContentTokenCount),
    cacheWriteTokens: inputTokens !== null ? 0 : null,
    totalTokens: count(usage.totalTokenCount) ?? (inputTokens !== null && outputTokens !== null ? inputTokens + outputTokens : null),
  };
}

export function normalizeOpenAIUsage(raw: unknown): TokenUsage {
  const usage = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const inputDetails = (usage.input_tokens_details ?? {}) as Record<string, unknown>;
  const outputDetails = (usage.output_tokens_details ?? {}) as Record<string, unknown>;
  const inputTokens = count(usage.input_tokens);
  const outputTokens = count(usage.output_tokens);
  return {
    inputTokens, outputTokens,
    cachedInputTokens: count(inputDetails.cached_tokens), cacheWriteTokens: count(inputDetails.cache_write_tokens),
    reasoningTokens: count(outputDetails.reasoning_tokens),
    totalTokens: count(usage.total_tokens) ?? (inputTokens !== null && outputTokens !== null ? inputTokens + outputTokens : null),
  };
}
