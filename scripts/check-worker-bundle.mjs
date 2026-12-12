import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
function files(dir) { return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? files(join(dir,entry.name)) : [join(dir,entry.name)]); }
// Inspect executable generated server code, excluding source maps and assets.
const bad = files(".open-next").filter((path) => /\.(?:js|mjs)$/.test(path) && !path.includes("/assets/") && /node:sqlite|nextstepTraceStores|traces\.sqlite|resume_saved/.test(readFileSync(path,"utf8")));
const env = readFileSync(".open-next/cloudflare/next-env.mjs","utf8");
if (/"(?:GEMINI_API_KEY|YOUTUBE_API_KEY|SUPABASE_SECRET_KEY|SUPABASE_SERVICE_ROLE_KEY)"\s*:/.test(env)) bad.push(".open-next/cloudflare/next-env.mjs");
bad.push(...files(".open-next").filter((path)=>/\/\.env(?:\.|$)/.test(path)));
const configuredKeys=[process.env.GEMINI_API_KEY,process.env.YOUTUBE_API_KEY].filter((key)=>key?.length>12);
for(const path of files(".open-next")) {
  const data=readFileSync(path);
  if(configuredKeys.some((key)=>data.includes(Buffer.from(key)))) bad.push(path);
}
if (bad.length) { console.error("Local tracing code or embedded private environment data found in Worker:", [...new Set(bad)]); process.exitCode=1; }
else console.log("PASS: Worker excludes SQLite/local trace storage, dotenv copies and embedded API credentials.");
