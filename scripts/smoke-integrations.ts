import { z } from "zod";
import { generateStructured } from "../src/lib/server/gemini";
import { getVideoMetadata, searchVideos } from "../src/lib/server/youtube";
import { createClient } from "@supabase/supabase-js";

let failures = 0;
async function check(name: string, configured: boolean, run: () => Promise<void>) {
  if (!configured) { console.log(`${name}: SKIPPED (missing credentials)`); return; }
  try { await run(); console.log(`${name}: PASS`); }
  catch (error) {
    failures++;
    // Only our safe errors; never stringify SDK/provider errors or credentials.
    console.log(`${name}: FAIL${error instanceof Error && error.name === "AppError" ? " (request rejected)" : " (check service configuration)"}`);
  }
}
async function main() {
await check("Gemini structured JSON (one small billable request)", !!process.env.GEMINI_API_KEY, async () => {
  const result = await generateStructured({ name: "integration_smoke", schema: z.object({ ok: z.boolean() }),
    systemInstruction: "Return JSON matching the provided schema.", prompt: "Return ok=true.", maxOutputTokens: 128, timeoutMs: 30_000 });
  if (!result.ok) throw new Error("Unexpected result");
});
await check("YouTube search and metadata (one search + one batch)", !!process.env.YOUTUBE_API_KEY, async () => {
  const result = await searchVideos({ query: "gradient descent explained", maxResults: 1 });
  const ids = result.items.map((item) => item.id.videoId);
  if (!ids.length || !(await getVideoMetadata(ids)).length) throw new Error("No public videos");
});
await check("Supabase public connection", !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, async () => {
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
  const { error } = await db.auth.getSession();
  if (error) throw new Error("Session client failed");
  // Verify anonymous users cannot retrieve the application's private records.
  const result = await db.from("learning_sessions").select("id").limit(1);
  if (!result.error || result.error.code !== "42501") throw new Error("Expected anonymous permission denial; verify migrations");
});
process.exitCode = failures ? 1 : 0;
}
void main();
