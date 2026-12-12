import { z } from "zod";
import { AppError, readBody } from "./http";
import { estimateCost, normalizeGeminiUsage } from "./pricing";
import { finishStep, startStep, type TraceContext } from "@/lib/server/persistence";
import type { ModelCost, TokenUsage } from "../tracing";

const defaultModel = "gemini-3.8-flash";
const blockedReasons = new Set(["SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "MODEL_ARMOR"]);

type ResponseBody = {
  responseId?: string;
  modelVersion?: string;
  candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { serviceTier?: string };
  error?: { message?: string; details?: Array<{ reason?: string }> };
};

export async function generateStructured<T>(options: {
  name: string; schema: z.ZodType<T>; systemInstruction: string; prompt: string; pdf?: Uint8Array;
  simplifySchema?: boolean;
  maxOutputTokens: number; timeoutMs?: number; signal?: AbortSignal;
  trace?: TraceContext; attempt?: number; metadata?: Record<string, unknown>;
}): Promise<T> {
  const model = process.env.GEMINI_MODEL?.trim() || defaultModel;
  const responseJsonSchema = z.toJSONSchema(options.schema, {
    target: "draft-7",
    override: ({ jsonSchema }) => {
      if (!options.simplifySchema) return;
      // Large nested bounds can exceed Gemini's decoding limits. The original
      // Zod schema still checks these bounds on the completed response.
      delete jsonSchema.minItems;
      delete jsonSchema.maxItems;
      delete jsonSchema.minimum;
      delete jsonSchema.maximum;
    },
  });
  delete responseJsonSchema.$schema;
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [{ text: options.prompt }];
  if (options.pdf) parts.push({ inlineData: { mimeType: "application/pdf", data: Buffer.from(options.pdf).toString("base64") } });
  const payload = {
    systemInstruction: { parts: [{ text: options.systemInstruction }] },
    contents: [{ role: "user", parts }],
    generationConfig: {
      responseMimeType: "application/json",
      responseJsonSchema,
      maxOutputTokens: options.maxOutputTokens,
      ...(model === defaultModel ? { thinkingConfig: { thinkingLevel: "LOW" } } : {}),
    },
  };
  const started = performance.now();
  const requestedAt = new Date();
  const step = options.trace ? await startStep(options.trace, {
    name: options.name, kind: "generation", input: payload, parentId: options.trace.stepId,
    provider: "google", model, attempt: options.attempt ?? 1,
    metadata: { promptVersion: `${options.name}-v1`, ...options.metadata },
  }) : null;
  let rawOutput: unknown = null;
  let usage: TokenUsage = normalizeGeminiUsage(null);
  let cost: ModelCost = estimateCost("google", model, usage, "standard", requestedAt);
  let actualModel = model;
  let providerRequestId: string | null = null;
  let providerResponseId: string | null = null;
  let failure: unknown = null;
  const metadata: Record<string, unknown> = { promptVersion: `${options.name}-v1`, ...options.metadata, serviceTier: "standard", requestedModel: model, modelReportedByProvider: false };
  try {
    const key = process.env.GEMINI_API_KEY?.trim();
    if (!key) throw new AppError(503, "Add GEMINI_API_KEY to .env and restart the application.");
    if (!/^gemini-[a-z0-9][a-z0-9.-]*$/.test(model)) {
      throw new AppError(503, "Set GEMINI_MODEL to a Gemini model ID in .env and restart the application.");
    }
    let response: Response;
    let text: string;
    try {
      response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.any([AbortSignal.timeout(options.timeoutMs ?? 180_000), ...(options.signal ? [options.signal] : [])]),
        cache: "no-store",
      });
      metadata.httpStatus = response.status;
      providerRequestId = response.headers.get("x-request-id");
      // Bound response buffering as well as model output tokens.
      text = new TextDecoder().decode(await readBody(response, 2_000_000));
    } catch (error) {
      if (error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name)) throw new AppError(504, "Generation took too long or was cancelled. Please try again.");
      throw new AppError(502, "Could not reach Gemini. Check your internet connection and try again.");
    }
    // Capture usage BEFORE checking refusals, completeness, or the output schema:
    // unsuccessful generations can still consume billable tokens.
    try { rawOutput = JSON.parse(text); } catch { rawOutput = text; }
    const result = (rawOutput && typeof rawOutput === "object" ? rawOutput : {}) as ResponseBody;
    actualModel = result.modelVersion || model;
    providerResponseId = result.responseId || null;
    usage = normalizeGeminiUsage(result.usageMetadata);
    const reportedTier = result.usageMetadata?.serviceTier?.toLowerCase();
    const serviceTier = !reportedTier || reportedTier === "unspecified" || reportedTier === "service_tier_unspecified" ? "standard" : reportedTier;
    cost = estimateCost("google", actualModel, usage, serviceTier, requestedAt);
    metadata.serviceTier = serviceTier;
    metadata.modelReportedByProvider = !!result.modelVersion;
    if (!response.ok) {
      const invalidKey = response.status === 401 || result.error?.details?.some((detail) => detail.reason === "API_KEY_INVALID");
      if (response.status === 400 && /schema.*too many states/i.test(result.error?.message ?? "")) {
        throw new AppError(502, "Gemini rejected the response format because its schema is too complex.");
      }
      const message = invalidKey ? "Gemini rejected the API key. Check GEMINI_API_KEY in .env and restart the app."
        : response.status === 429 ? "Gemini's quota or rate limit was reached. Check your API billing and try again later."
        : response.status === 403 ? "This Google project does not have permission to make this Gemini request. Check your key restrictions and project access."
        : response.status === 404 ? `The configured model (${model}) is unavailable. Check GEMINI_MODEL in .env.`
        : response.status === 400 ? "Gemini rejected the generation request. See the session trace for details."
        : "Gemini is temporarily unavailable. Please try again.";
      throw new AppError(response.status === 429 ? 429 : 502, message);
    }
    const candidate = result.candidates?.[0];
    const blockReason = result.promptFeedback?.blockReason;
    if ((blockReason && blockReason !== "BLOCK_REASON_UNSPECIFIED") || blockedReasons.has(candidate?.finishReason ?? "")) {
      throw new AppError(422, "Gemini could not complete this request. Please check the resume and career goal.");
    }
    if (candidate?.finishReason !== "STOP") throw new AppError(502, "The generated response was incomplete. Please try again.");
    let parsed: unknown;
    try { parsed = JSON.parse((candidate.content?.parts ?? []).filter((part) => !part.thought).map((part) => part.text ?? "").join("")); }
    catch { throw new AppError(502, "Gemini returned an unreadable response. Please try again."); }
    const checked = options.schema.safeParse(parsed);
    if (!checked.success) throw new AppError(502, "The generated content did not pass validation. Please try again.");
    return checked.data;
  } catch (error) {
    failure = { name: error instanceof Error ? error.name : "unknown", message: error instanceof Error ? error.message : "Unknown error" };
    throw error;
  } finally {
    const durationMs = performance.now() - started;
    if (step) await finishStep(step, {
      status: failure ? "error" : "completed", output: rawOutput, error: failure, usage, cost,
      model: actualModel, providerRequestId, providerResponseId, metadata,
    }, durationMs);
    // Compact terminal correlation only. Payloads are retained privately in SQLite.
    console.info("Gemini generation", { sessionId: options.trace?.sessionId, runId: options.trace?.runId, operation: options.name,
      provider: "google", model: actualModel, durationMs: Math.round(durationMs), inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens, estimatedUsd: cost.usd, status: failure ? "error" : "completed" });
  }
}
