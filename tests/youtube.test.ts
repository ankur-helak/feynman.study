import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { getVideoMetadata, searchVideos } from "../src/lib/server/youtube";
const original = process.env.YOUTUBE_API_KEY;
afterEach(() => { mock.restoreAll(); if (original === undefined) delete process.env.YOUTUBE_API_KEY; else process.env.YOUTUBE_API_KEY = original; });
test("YouTube rejects missing credentials before making a request", async () => {
  delete process.env.YOUTUBE_API_KEY;
  const network = mock.method(globalThis,"fetch",async () => { throw new Error("unexpected network"); });
  await assert.rejects(searchVideos({query:"calculus"}), /YOUTUBE_API_KEY/);
  assert.equal(network.mock.callCount(),0);
});
test("search is bounded and requests embeddable videos without exposing key in URL", async () => {
  process.env.YOUTUBE_API_KEY="fictional-test-key";
  mock.method(globalThis,"fetch",async (value: URL, init: RequestInit) => {
    assert.equal(value.pathname,"/youtube/v3/search"); assert.equal(value.searchParams.get("videoEmbeddable"),"true");
    assert.equal(value.searchParams.get("maxResults"),"5"); assert.equal(value.toString().includes("fictional-test-key"),false);
    assert.equal((init.headers as Record<string,string>)["X-Goog-Api-Key"],"fictional-test-key");
    return Response.json({items:[{id:{videoId:"sDv4f4s2SB8"},snippet:{title:"Gradient descent",channelTitle:"StatQuest",description:"0:00 Introduction"}}]});
  });
  assert.equal((await searchVideos({query:"gradient descent"})).items[0].id.videoId,"sDv4f4s2SB8");
  await assert.rejects(searchVideos({query:"gradient descent",maxResults:51}));
});
test("metadata batches unique IDs and retains descriptions, duration, license, availability", async () => {
  process.env.YOUTUBE_API_KEY="fictional-test-key";
  mock.method(globalThis,"fetch",async (url: URL) => {
    assert.equal(url.searchParams.get("id"),"sDv4f4s2SB8,vtOI7NgXMQQ");
    return Response.json({items:[{id:"sDv4f4s2SB8",snippet:{title:"Gradient Descent",channelTitle:"StatQuest",description:"0:00 Introduction\n1:25 Main ideas"},contentDetails:{duration:"PT23M54S",regionRestriction:{blocked:["XX"]}},status:{embeddable:true,license:"youtube"},statistics:{viewCount:"100"}}]});
  });
  const [video]=await getVideoMetadata(["sDv4f4s2SB8","vtOI7NgXMQQ","sDv4f4s2SB8"]);
  assert.equal(video.contentDetails.duration,"PT23M54S"); assert.equal(video.status.license,"youtube");
  assert.match(video.snippet.description,/1:25/); assert.ok(video.statistics);
});
test("YouTube quota and malformed response errors are safe", async () => {
  process.env.YOUTUBE_API_KEY="fictional-test-key";
  mock.method(globalThis,"fetch",async () => new Response("private provider details",{status:403}));
  await assert.rejects(searchVideos({query:"calculus"}), /quota or access/);
  mock.restoreAll(); mock.method(globalThis,"fetch",async () => Response.json({items:[{}]}));
  await assert.rejects(getVideoMetadata(["sDv4f4s2SB8"]), /invalid or oversized/);
});
