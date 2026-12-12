import { requireLocalDebug } from "@/lib/server/debug-access";
import { AppError, errorResponse } from "@/lib/server/http";
import { readResume } from "@/lib/server/persistence";

export const runtime = "nodejs";
export async function GET(request: Request, { params }: { params: Promise<{ sessionId: string; artifactId: string }> }) {
  try {
    requireLocalDebug(request.headers);
    const { sessionId, artifactId } = await params;
    const saved = await readResume(sessionId, artifactId);
    if (!saved) throw new AppError(404, "Resume not found in this session.");
    return new Response(new Uint8Array(saved.bytes), { headers: {
      "Content-Type": "application/pdf", "Cache-Control": "no-store",
      // Fixed ASCII fallback plus RFC 5987 encoding avoids header injection.
      "Content-Disposition": `attachment; filename="resume.pdf"; filename*=UTF-8''${encodeURIComponent(saved.artifact.filename).replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)}`,
      "X-Content-Type-Options": "nosniff",
    } });
  } catch (error) { return errorResponse(error); }
}
