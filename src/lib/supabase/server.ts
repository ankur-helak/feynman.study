import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { supabaseConfig } from "./config";

export async function serverClient() {
  const { url, key } = supabaseConfig();
  const [jar, requestHeaders] = await Promise.all([cookies(), headers()]);
  const host = requestHeaders.get("host") ?? "";
  const loopback = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host);
  return createServerClient(url, key, { cookieOptions: { httpOnly: true, secure: !loopback }, cookies: {
    getAll: () => jar.getAll(),
    setAll(values) {
      try { values.forEach(({ name, value, options }) => jar.set(name, value, options)); }
      catch { /* Server Components cannot set cookies; middleware refreshes them. */ }
    },
  } });
}
