import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
const paths=execFileSync("git",["ls-files","--cached","--others","--exclude-standard","-z"],{encoding:"utf8",stdio:["ignore","pipe","ignore"]}).split("\0").filter(Boolean);
const secrets=[process.env.GEMINI_API_KEY,process.env.YOUTUBE_API_KEY].filter((key)=>key?.length>12);
const bad=[];
for(const path of paths) {
  if(/^(?:\.env(?:\..*)?|\.dev\.vars(?:\..*)?|\.data\/)/.test(path)&&!path.endsWith(".example")) {bad.push(path);continue;}
  const text=readFileSync(path,"utf8");
  if(secrets.some((key)=>text.includes(key))||/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(text)) bad.push(path);
}
if(bad.length) {console.error("FAIL: sensitive content or paths:",bad);process.exitCode=1;}
else console.log("PASS: tracked and unignored files exclude populated environment files, local data, configured API keys and private keys.");
