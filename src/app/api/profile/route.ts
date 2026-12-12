import { extractionSchema } from "@/lib/schemas";
import { AppError, jsonResponse, readBody } from "@/lib/server/http";
import { generateStructured } from "@/lib/server/gemini";
import { extractionPrompt } from "@/lib/server/prompts";
import { tracedRequest } from "@/lib/server/trace-request";
import { recordEvent, saveResume } from "@/lib/server/persistence";

export const runtime = "nodejs";
export const maxDuration = 240;

export async function POST(request: Request) {
  return tracedRequest(request, "profile", async (trace) => {
    if (request.headers.get("x-resume-consent") !== "true") {
      throw new AppError(400, "Please agree to sending your resume to Google Gemini before continuing.");
    }
    if (request.headers.get("content-type")?.split(";")[0] !== "application/pdf") {
      throw new AppError(415, "Please upload a PDF resume.");
    }
    // Receive the PDF directly, without multipart or base64 overhead on upload.
    // Save one private artifact; inline bytes are removed from persisted trace JSON.
    const bytes = await readBody(request, 3_000_000);
    const header = new TextDecoder().decode(bytes.slice(0, 8));
    const ending = new TextDecoder().decode(bytes.slice(-2048));
    if (!header.startsWith("%PDF-") || !ending.includes("%%EOF")) {
      throw new AppError(400, "This file does not look like a complete PDF. Please export your resume as a PDF and upload it again.");
    }
    let filename = "resume.pdf";
    try { filename = decodeURIComponent(request.headers.get("x-resume-filename") || "resume.pdf"); } catch { /* Keep the fallback for malformed headers. */ }
    const artifact = process.env.NODE_ENV !== "production" && process.env.ENABLE_LOCAL_RESUME_RETENTION === "true"
      ? await saveResume(trace.sessionId, bytes, filename) : null;
    if (artifact) await recordEvent(trace, "resume_saved", artifact);
    const profile = await generateStructured({
      name: "resume_profile",
      schema: extractionSchema,
      systemInstruction: extractionPrompt,
      prompt: "Extract this resume's professional profile for the user to review.",
      pdf: bytes,
      maxOutputTokens: 5000,
      signal: request.signal,
      trace,
      metadata: artifact ? { resumeArtifactId: artifact.id, resumeSha256: artifact.sha256 } : {},
    });
    if (!profile.isResume) throw new AppError(422, "We could not read a resume from this PDF. Please upload a readable, unlocked resume PDF.");
    return jsonResponse({ profile });
  });
}
