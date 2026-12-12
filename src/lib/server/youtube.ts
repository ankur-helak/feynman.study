import { z } from "zod";
import { AppError, readBody } from "./http";

const videoId = z.string().regex(/^[A-Za-z0-9_-]{11}$/);
const snippet = z.object({ title: z.string(), channelTitle: z.string(), description: z.string() }).passthrough();
const video = z.object({
  id: videoId, snippet,
  contentDetails: z.object({ duration: z.string(), regionRestriction: z.object({ allowed: z.array(z.string()).optional(), blocked: z.array(z.string()).optional() }).optional() }).passthrough(),
  status: z.object({ embeddable: z.boolean(), license: z.string(), privacyStatus: z.string().optional(), uploadStatus: z.string().optional() }).passthrough(),
}).passthrough();
export type YouTubeVideo = z.infer<typeof video>;
export type VideoSearchOptions = { query: string; language?: string; maxResults?: number; signal?: AbortSignal };

async function request<T>(endpoint: string, params: Record<string,string>, schema: z.ZodType<T>, signal?: AbortSignal): Promise<T> {
  const key = process.env.YOUTUBE_API_KEY?.trim();
  if (!key) throw new AppError(503, "Set YOUTUBE_API_KEY on the server to enable YouTube requests.");
  const url = new URL(`https://www.googleapis.com/youtube/v3/${endpoint}`);
  Object.entries(params).forEach(([name,value]) => url.searchParams.set(name,value));
  let response: Response;
  try {
    response = await fetch(url, { headers: { "X-Goog-Api-Key": key }, cache: "no-store",
      signal: AbortSignal.any([AbortSignal.timeout(15_000), ...(signal ? [signal] : [])]) });
  } catch { throw new AppError(502, "YouTube could not be reached. Please try later."); }
  if (!response.ok) {
    // Do not propagate Google's response or request URL (which may contain keys).
    throw new AppError(response.status === 403 || response.status === 429 ? 429 : 502,
      response.status === 403 || response.status === 429 ? "YouTube quota or access limit reached. Please try later." : "YouTube is temporarily unavailable.");
  }
  try {
    const bytes = await readBody(response, 1_000_000);
    return schema.parse(JSON.parse(new TextDecoder().decode(bytes)));
  } catch { throw new AppError(502, "YouTube returned an invalid or oversized response."); }
}

// One bounded search, no pagination/retry loop. Callers must enforce user quotas
// when discovery becomes a product endpoint. This milestone exposes no endpoint.
export async function searchVideos(options: VideoSearchOptions) {
  const query = z.string().trim().min(2).max(300).parse(options.query);
  const count = z.number().int().min(1).max(10).parse(options.maxResults ?? 5);
  const language = z.string().regex(/^[a-z]{2}(?:-[A-Za-z]{2})?$/).parse(options.language ?? "en");
  return request("search", { part: "snippet", type: "video", videoEmbeddable: "true",
    q: query, relevanceLanguage: language, maxResults: String(count), safeSearch: "moderate" },
    z.object({ items: z.array(z.object({ id: z.object({ videoId }), snippet })) }), options.signal);
}

// Batch up to 50 IDs; retain full public parts, including creator descriptions,
// durations, availability, statistics and license. No indefinite metadata cache.
export async function getVideoMetadata(ids: string[], signal?: AbortSignal): Promise<YouTubeVideo[]> {
  const checked = z.array(videoId).min(1).max(50).parse(ids);
  const result = await request("videos", { part: "snippet,contentDetails,status,statistics,topicDetails",
    id: [...new Set(checked)].join(",") }, z.object({ items: z.array(video) }), signal);
  return result.items;
}
