// Local-only synthetic runtime probe; never imported by the application Worker.
import { createClient } from "@supabase/supabase-js";
import { courseSchema, extractionSchema, lessonSchema } from "../src/lib/schemas";
import { course, extraction, lesson } from "../tests/fixtures";
import { readBody } from "../src/lib/server/http";
export default { async fetch() {
  const start = performance.now();
  const pdf = new Uint8Array(3_000_000); pdf.set(new TextEncoder().encode("%PDF-1.7"));
  const bytes = await readBody(new Response(pdf),3_000_000);
  const encoded = Buffer.from(bytes).toString("base64");
  const pdfMs = performance.now()-start;
  const jsonStart = performance.now();
  const plan = structuredClone(course);
  plan.weeks = Array.from({length:52},(_,i)=>({...plan.weeks[0],week:i+1}));
  courseSchema.parse(JSON.parse(JSON.stringify(plan)));
  extractionSchema.parse(JSON.parse(JSON.stringify(extraction)));
  lessonSchema.parse(JSON.parse(JSON.stringify(lesson)));
  const validationMs = performance.now()-jsonStart;
  let calls=0;
  const db = createClient("https://example.supabase.co","fictional-publishable-key",{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:async()=>{
    calls++; return Response.json({id:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",aud:"authenticated",role:"authenticated",email:"fictional@example.test",app_metadata:{provider:"email"},user_metadata:{},created_at:"2026-12-12T00:00:00Z"});
  }}});
  const authStart=performance.now();
  const auth=await db.auth.getUser("fictional-token");
  if(auth.error||!auth.data.user||calls!==1||encoded.length!==4_000_000) throw new Error("Runtime probe failed");
  return Response.json({runtime:"workerd",pdfBytes:bytes.length,pdfBufferAndBase64Ms:pdfMs,jsonAndZodMs:validationMs,mockedSupabaseAuthMs:performance.now()-authStart,
    note:"Synthetic fixtures; elapsed timings are not metered production CPU or peak memory. No external API calls."});
} };
