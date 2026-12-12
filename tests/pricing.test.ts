import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { estimateCost, normalizeGeminiUsage, normalizeOpenAIUsage } from "../src/lib/server/pricing";

const usage = normalizeOpenAIUsage({ input_tokens: 1000, input_tokens_details: { cached_tokens: 200, cache_write_tokens: 300 }, output_tokens: 100, output_tokens_details: { reasoning_tokens: 40 }, total_tokens: 1100 });

test("every model option in .env.example has a verified price", () => {
  const template = readFileSync(new URL("../.env.example", import.meta.url), "utf8");
  const model = template.match(/^GEMINI_MODEL=(\S+)$/m)?.[1];
  assert.ok(model);
  const geminiUsage = normalizeGeminiUsage({ promptTokenCount: 1000, cachedContentTokenCount: 200, candidatesTokenCount: 100, thoughtsTokenCount: 40 });
  assert.equal(geminiUsage.totalTokens, 1140);
  assert.equal(geminiUsage.outputTokens, 140);
  const december = estimateCost("google", model, geminiUsage, "standard", new Date("2026-12-12"));
  const january = estimateCost("google", model, geminiUsage, "standard", new Date("2027-01-01"));
  assert.ok(Math.abs(december.usd! - 0.00114) < 1e-12);
  assert.equal(january.usd, december.usd! * 2);
  assert.equal(estimateCost("google", model, normalizeGeminiUsage(null), "standard").status, "unknown");
});


test("all seven model prices handle ordinary input, caching, and output correctly", () => {
  // This sample has 500 ordinary input, 200 cached input, 300 cache-write,
  // and 100 output tokens. Expected totals are independent worked calculations.
  const expected: Record<string, number> = {
    "gpt-6.1-sol": 0.00277, "gpt-6-astra": 0.01395, "gpt-6-luna": 0.0001395,
    "gpt-6-sol": 0.00279, "gpt-5.6-sol": 0.00558, "gpt-5.6-terra": 0.00299, "gpt-5.6-luna": 0.000299,
  };
  for (const [model, total] of Object.entries(expected)) {
    const cost = estimateCost("openai", model, usage, "default");
    assert.ok(Math.abs(cost.usd! - total) < 1e-12, `${model}: expected ${total}, received ${cost.usd}`);
    const long = estimateCost("openai", model, { ...usage, inputTokens: 300_000 }, "default");
    assert.equal(long.pricing?.inputPerMillion, cost.pricing!.inputPerMillion * 2);
    assert.equal(long.pricing?.cachedInputPerMillion, cost.pricing!.cachedInputPerMillion * 2);
    assert.equal(long.pricing?.cacheWritePerMillion, cost.pricing!.cacheWritePerMillion * 2);
    assert.equal(long.pricing?.outputPerMillion, cost.pricing!.outputPerMillion * 1.5);
  }
});

test("pricing separates ordinary input, cache reads, cache writes, and billable output", () => {
  const cost = estimateCost("openai", "gpt-6.1-sol", usage, "default");
  assert.equal(cost.status, "estimated");
  assert.ok(Math.abs(cost.inputUsd! - 0.001) < 1e-12);
  assert.ok(Math.abs(cost.cachedInputUsd! - 0.00002) < 1e-12);
  assert.ok(Math.abs(cost.cacheWriteUsd! - 0.00075) < 1e-12);
  assert.ok(Math.abs(cost.outputUsd! - 0.001) < 1e-12);
  assert.ok(Math.abs(cost.usd! - 0.00277) < 1e-12);
  assert.equal(cost.pricing?.currency, "USD");
});

test("reasoning tokens are already included in output cost", () => {
  const withReasoning = estimateCost("openai", "gpt-6.1-sol", usage, "default");
  const withoutReasoning = estimateCost("openai", "gpt-6.1-sol", { ...usage, reasoningTokens: 0 }, "default");
  assert.equal(withReasoning.usd, withoutReasoning.usd);
});

test("missing usage, unknown models, providers, or tiers never invent zero costs", () => {
  const cases = [
    estimateCost("openai", "unknown-model", usage, "default"),
    estimateCost("google", "gpt-6.1-sol", usage, "default"),
    estimateCost("anthropic", "claude-example", usage, "default"),
    estimateCost("openai", "gpt-6.1-sol", normalizeOpenAIUsage(null), "default"),
    estimateCost("openai", "gpt-6.1-sol", usage, "unknown-tier"),
    estimateCost("openai", "gpt-6.1-sol", { ...usage, cachedInputTokens: null }, "default"),
  ];
  for (const cost of cases) { assert.equal(cost.status, "unknown"); assert.equal(cost.usd, null); assert.ok(cost.reason); }
});

test("service tier and long-context multipliers are saved in the rate snapshot", () => {
  const normal = estimateCost("openai", "gpt-6.1-sol", usage, "default");
  const fast = estimateCost("openai", "gpt-6.1-sol", usage, "fast");
  assert.equal(fast.usd, normal.usd! * 2);
  const long = estimateCost("openai", "gpt-6.1-sol", { ...usage, inputTokens: 300_000 }, "default");
  assert.equal(long.pricing?.inputPerMillion, 4); assert.equal(long.pricing?.outputPerMillion, 15);
  assert.equal(long.pricing?.longContext, true);
});

test("cache categories cannot exceed the total input count", () => {
  assert.equal(estimateCost("openai", "gpt-6.1-sol", { ...usage, inputTokens: 100 }, "default").status, "unknown");
});

test("normalization preserves unknown counts and safely derives a missing total", () => {
  assert.equal(normalizeOpenAIUsage(null).inputTokens, null);
  const normalized = normalizeOpenAIUsage({ input_tokens: 10, output_tokens: 20 });
  assert.equal(normalized.totalTokens, 30); assert.equal(normalized.cachedInputTokens, null);
  assert.equal(normalizeOpenAIUsage({ input_tokens: -1, output_tokens: "20" }).totalTokens, null);
});
