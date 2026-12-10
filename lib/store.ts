const URL_ = process.env.UPSTASH_REDIS_REST_URL?.trim();
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();

export const storeReady = Boolean(URL_ && TOKEN);

export type RedisResult = { result?: unknown; error?: string };

export async function redis(cmds: unknown[][]): Promise<RedisResult[]> {
  if (!storeReady) throw new Error("store_not_configured");
  const r = await fetch(`${URL_}/pipeline`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(cmds),
    cache: "no-store",
    signal: AbortSignal.timeout(3000),
  });
  if (!r.ok) throw new Error(`redis_${r.status}`);
  const out = (await r.json()) as RedisResult[];
  if (!Array.isArray(out) || out.some((x) => Boolean(x?.error))) {
    throw new Error("redis_cmd_error");
  }
  return out;
}
