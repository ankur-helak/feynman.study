import assert from "node:assert/strict";
const base = process.env.WORKER_TEST_URL || "http://127.0.0.1:8787";
const home = await fetch(base);
assert.equal(home.status,200);
assert.match(await home.text(),/Feynman.study/);
assert.equal(new URL(home.url).pathname, "/login");
assert.match(home.headers.get("cache-control") ?? "", /no-store/);
for (const path of ["/debug/sessions","/debug/sessions/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","/api/debug/sessions/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"]) {
  assert.equal((await fetch(base+path)).status,404,path);
}
for (const path of ["profile","course","lesson","sessions","learning/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/progress"]) {
  const response = await fetch(`${base}/api/${path}`, { method:"POST",headers:{"Content-Type":"application/json",Origin:base},body:"{}" });
  assert.ok([401,503].includes(response.status),`${path}: expected auth/config rejection, received ${response.status}`);
  assert.equal(response.headers.get("cache-control").includes("no-store"),true);
}
console.log("PASS: local Worker renders branding, denies production debug access, protects all generation/session routes, and disables response caching.");
