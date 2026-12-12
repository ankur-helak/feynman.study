import { AppError } from "./http";

// The trace contains resumes and model payloads. This viewer is a local
// development tool, so both pages and API downloads enforce the same boundary.
export function requireLocalDebug(headers: Headers) {
  if (process.env.NODE_ENV !== "development" || process.env.ENABLE_DEBUG_TRACING !== "true") throw new AppError(404, "Not found.");
  const host = headers.get("host");
  let hostname = "";
  try { hostname = new URL(`http://${host}`).hostname; } catch { /* Reject below. */ }
  if (!host || !["localhost", "127.0.0.1", "[::1]"].includes(hostname)) throw new AppError(403, "Trace access is limited to this computer.");
  if (headers.get("sec-fetch-site") === "cross-site") throw new AppError(403, "Open the local trace viewer directly.");
  const origin = headers.get("origin");
  if (origin && origin !== `http://${host}`) throw new AppError(403, "Open the local trace viewer directly.");
}
