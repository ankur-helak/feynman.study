// Serializable types shared by the local trace viewer and the server. Provider
// names describe the adapter that made the call, not a guess based on model ID.
export type Provider = "openai" | "google" | "anthropic";
export type TokenUsage = {
  inputTokens: number | null;
  cachedInputTokens: number | null;
  cacheWriteTokens: number | null;
  outputTokens: number | null;
  reasoningTokens: number | null;
  totalTokens: number | null;
};
export type PriceSnapshot = {
  provider: Provider;
  model: string;
  currency: "USD";
  inputPerMillion: number;
  cachedInputPerMillion: number;
  cacheWritePerMillion: number;
  outputPerMillion: number;
  checkedAt: string;
  source: string;
  serviceTier: string;
  longContext: boolean;
};
export type ModelCost = {
  status: "estimated" | "unknown";
  usd: number | null;
  inputUsd: number | null;
  cachedInputUsd: number | null;
  cacheWriteUsd: number | null;
  outputUsd: number | null;
  reason: string | null;
  pricing: PriceSnapshot | null;
};
export type TraceStep = {
  sequence: number;
  id: string;
  sessionId: string;
  runId: string;
  parentId: string | null;
  kind: "request" | "generation" | "event";
  name: string;
  attempt: number | null;
  status: "started" | "completed" | "error" | "rejected";
  startedAt: string;
  endedAt: string | null;
  durationMs: number | null;
  provider: Provider | null;
  requestedModel: string | null;
  model: string | null;
  providerRequestId: string | null;
  providerResponseId: string | null;
  input: unknown;
  output: unknown;
  error: unknown;
  metadata: Record<string, unknown>;
  usage: TokenUsage | null;
  cost: ModelCost | null;
};
export type ResumeArtifact = {
  id: string;
  sessionId: string;
  filename: string;
  bytes: number;
  sha256: string;
  createdAt: string;
};
export type TraceSession = {
  id: string;
  createdAt: string;
  updatedAt: string;
  initialInput: unknown;
};

export function summarizeSteps(steps: TraceStep[]) {
  const generations = steps.filter((step) => step.kind === "generation");
  const sum = (key: keyof TokenUsage) => generations.reduce((total, step) => total + (step.usage?.[key] ?? 0), 0);
  return {
    calls: generations.length,
    inputTokens: sum("inputTokens"), outputTokens: sum("outputTokens"),
    cachedInputTokens: sum("cachedInputTokens"), cacheWriteTokens: sum("cacheWriteTokens"),
    reasoningTokens: sum("reasoningTokens"), totalTokens: sum("totalTokens"),
    knownCostUsd: generations.reduce((total, step) => total + (step.cost?.usd ?? 0), 0),
    unknownCostCalls: generations.filter((step) => step.cost?.usd == null).length,
    unknownUsageCalls: generations.filter((step) => step.usage?.inputTokens == null || step.usage?.outputTokens == null).length,
    modelDurationMs: generations.reduce((total, step) => total + (step.durationMs ?? 0), 0),
    // Only sum root requests here, otherwise nested generation time is counted twice.
    requestDurationMs: steps.filter((step) => step.kind === "request").reduce((total, step) => total + (step.durationMs ?? 0), 0),
  };
}

export function formatUsd(value: number | null) {
  return value == null ? "Unknown" : `$${value.toFixed(6)}`;
}
export function formatDuration(ms: number | null) {
  if (ms == null) return "Unfinished";
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`;
}
