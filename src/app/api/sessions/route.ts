import { z } from "zod";
import { paceSchema } from "@/lib/schemas";
import { AppError, errorResponse, guardRequest, jsonResponse, readJson } from "@/lib/server/http";
import { createSession } from "@/lib/server/trace-store";

export const runtime = "nodejs";
const initialInputSchema = z.object({
  targetRole: z.string().trim().min(3).max(300), pace: paceSchema,
  resume: z.object({ filename: z.string().max(180), bytes: z.number().int().min(1).max(3_000_000) }).nullable(),
});
export async function POST(request: Request) {
  try {
    guardRequest(request, "session");
    if (request.headers.get("x-trace-consent") !== "true") throw new AppError(400, "Please agree to saving your resume and session trace before continuing.");
    const input = await readJson(request, initialInputSchema);
    return jsonResponse({ sessionId: createSession(input).id }, 201);
  } catch (error) { return errorResponse(error); }
}
