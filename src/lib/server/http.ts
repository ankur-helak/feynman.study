import { z } from "zod";

export class AppError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

// Local prototype only: this is an in-process guard, not a distributed rate limiter.
// No resume text, request bodies, or API credentials are retained here.
const requests = new Map<string, { count: number; until: number }>();
const loopbackAuthority = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;

function requestOrigin(request: Request): string | null {
  const url = new URL(request.url);
  const host = request.headers.get("host");
  // Next.js can use the bind address for request.url. On loopback, compare
  // against the browser's actual destination, including its port.
  if (host && loopbackAuthority.test(url.host)) {
    return loopbackAuthority.test(host) ? `${url.protocol}//${host.toLowerCase()}` : null;
  }
  return url.origin;
}

export function guardSameOrigin(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") throw new AppError(403, "Please make this request from the application.");
  const origin = request.headers.get("origin");
  if (origin && origin !== requestOrigin(request)) {
    throw new AppError(403, "Please make this request from the application.");
  }
}

export function guardRequest(request: Request, operation: string) {
  guardSameOrigin(request);
  const now = Date.now();
  for (const [key, entry] of requests) if (entry.until <= now) requests.delete(key);
  // The development server binds to loopback. A public deployment needs auth and
  // a shared rate limiter; trusting a caller-supplied IP header would not provide that.
  const key = operation;
  const entry = requests.get(key) ?? { count: 0, until: now + 10 * 60 * 1000 };
  if (entry.count >= 40) throw new AppError(429, "Too many requests. Please try again in a few minutes.");
  entry.count++;
  requests.set(key, entry);
}

// Read a bounded stream rather than trusting Content-Length or buffering an
// unlimited JSON/PDF body. This also covers chunked requests.
export async function readBody(request: Pick<Request, "headers" | "body">, maxBytes: number): Promise<Uint8Array> {
  if (Number(request.headers.get("content-length")) > maxBytes) {
    throw new AppError(413, "This upload or request is too large.");
  }
  if (!request.body) throw new AppError(400, "The request is empty.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new AppError(413, "This upload or request is too large.");
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

export async function readJson<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  const bytes = await readBody(request, 250_000);
  let json: unknown;
  try { json = JSON.parse(new TextDecoder().decode(bytes)); }
  catch { throw new AppError(400, "Please send a valid JSON request."); }
  const result = schema.safeParse(json);
  if (!result.success) {
    throw new AppError(400, result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).slice(0, 3).join(" "));
  }
  return result.data;
}

export function jsonResponse(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export function errorResponse(error: unknown) {
  if (error instanceof AppError) return jsonResponse({ error: error.message }, error.status);
  // Deliberately avoid logging raw errors: upstream bodies may contain user data.
  console.error("Request failed", { kind: error instanceof Error ? error.name : "unknown" });
  return jsonResponse({ error: "Something went wrong. Please try again." }, 500);
}
