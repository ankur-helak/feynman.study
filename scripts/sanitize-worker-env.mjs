import { existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
const allowed = new Set(["NEXT_PUBLIC_APP_URL","NEXT_PUBLIC_SUPABASE_URL","NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "GEMINI_MODEL","ENABLE_VIDEO_RESOURCES","ENABLE_GEMINI_VIDEO_ANALYSIS","ENABLE_DEBUG_TRACING","ENABLE_LOCAL_RESUME_RETENTION"]);
const target = ".open-next/cloudflare/next-env.mjs";
const input = readFileSync(target,"utf8");
let count=0;
const output=input.replace(/^export const (production|development|test) = (.+);$/gm,(_line,mode,json)=>{
  count++;
  const parsed=JSON.parse(json);
  return `export const ${mode} = ${JSON.stringify(Object.fromEntries(Object.entries(parsed).filter(([key])=>allowed.has(key))))};`;
});
if(count!==3) throw new Error("OpenNext environment output format changed; refusing an unchecked Worker build.");
writeFileSync(target,output);
function scrub(directory) {
  if(!existsSync(directory)) return;
  for(const entry of readdirSync(directory,{withFileTypes:true})) {
    const path=join(directory,entry.name);
    if(entry.isDirectory()) scrub(path);
    else if(/^\.env(?:\.|$)/.test(basename(path))) unlinkSync(path);
  }
}
// Only generated artifacts. Never change the source project's environment files.
scrub(".open-next/server-functions");
scrub(".next/standalone");
console.log("PASS: generated Worker environment contains allow-listed non-secret settings only; generated dotenv copies removed.");
