import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { authentication } from "../src/lib/server/auth";
import { POST as plan } from "../src/app/api/course/route";
import { POST as sessions } from "../src/app/api/sessions/route";
import { AppError } from "../src/lib/server/http";
const old = process.env.NODE_ENV;
afterEach(() => { mock.restoreAll(); if(old===undefined) Reflect.deleteProperty(process.env,"NODE_ENV"); else Reflect.set(process.env,"NODE_ENV",old); });
test("production AI requests require verified identity before processing",async()=>{
  Reflect.set(process.env,"NODE_ENV","production");
  const auth=mock.method(authentication,"requireUser",async()=>{throw new AppError(401,"Please sign in to continue.");});
  const network=mock.method(globalThis,"fetch",async()=>{throw new Error("No provider call expected");});
  for(const route of [plan,sessions]) {
    const response=await route(new Request("https://feynman.study/api/course",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"}));
    assert.equal(response.status,401); assert.equal(response.headers.get("cache-control"),"no-store");
  }
  assert.equal(auth.mock.callCount(),2); assert.equal(network.mock.callCount(),0);
});
