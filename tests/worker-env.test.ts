import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const script=resolve("scripts/sanitize-worker-env.mjs");
test("Worker build sanitisation removes private defaults and generated dotenv copies while preserving source secrets",()=>{
  const dir=mkdtempSync(join(tmpdir(),"feynman-worker-env-"));
  try {
    mkdirSync(join(dir,".open-next/cloudflare"),{recursive:true});
    mkdirSync(join(dir,".open-next/server-functions/default"),{recursive:true});
    mkdirSync(join(dir,".next/standalone"),{recursive:true});
    const env=Object.fromEntries(["GEMINI_API_KEY","YOUTUBE_API_KEY","DATABASE_PASSWORD","NEXT_PUBLIC_SUPABASE_URL"].map(k=>[k,k==="NEXT_PUBLIC_SUPABASE_URL"?"https://example.supabase.co":"fictional-sensitive-value"]));
    const target=join(dir,".open-next/cloudflare/next-env.mjs");
    writeFileSync(target,["production","development","test"].map(mode=>`export const ${mode} = ${JSON.stringify(env)};`).join("\n"));
    for(const name of [".env",".open-next/server-functions/default/.env",".next/standalone/.env.local"]) writeFileSync(join(dir,name),"fictional-source-secret");
    execFileSync(process.execPath,[script],{cwd:dir,stdio:"pipe"});
    const output=readFileSync(target,"utf8");
    assert.equal(output.includes("fictional-sensitive-value"),false);
    assert.equal(output.includes("https://example.supabase.co"),true);
    assert.equal(existsSync(join(dir,".open-next/server-functions/default/.env")),false);
    assert.equal(existsSync(join(dir,".next/standalone/.env.local")),false);
    assert.equal(readFileSync(join(dir,".env"),"utf8"),"fictional-source-secret");
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
test("Worker sanitisation fails closed if the adapter's generated format changes",()=>{
  const dir=mkdtempSync(join(tmpdir(),"feynman-worker-format-"));
  try {
    mkdirSync(join(dir,".open-next/cloudflare"),{recursive:true});
    writeFileSync(join(dir,".open-next/cloudflare/next-env.mjs"),"export default {};");
    assert.throws(()=>execFileSync(process.execPath,[script],{cwd:dir,stdio:"pipe"}));
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
