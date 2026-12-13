import { authentication } from "@/lib/server/auth";
import { updateProgress } from "@/lib/server/learning-data";
import { progressSchema } from "@/lib/learning";
import { errorResponse, guardSameOrigin, jsonResponse, readJson } from "@/lib/server/http";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    guardSameOrigin(request);
    const identity = await authentication.requireUser();
    await updateProgress(identity, (await params).id, await readJson(request, progressSchema));
    return jsonResponse({ saved: true });
  } catch (error) {
    return errorResponse(error);
  }
}
