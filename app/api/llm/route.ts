export const dynamic = "force-dynamic";

const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 12;

type Bucket = { count: number; resetAt: number };
const g = globalThis as unknown as { __llmRateMap?: Map<string, Bucket> };
const rateMap = (g.__llmRateMap ??= new Map());

async function isRateLimited(ip: string): Promise<boolean> {
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (redisUrl && redisToken) {
    try {
      const rKey = `tailnotes:rl:${ip}:${Math.floor(Date.now() / WINDOW_MS)}`;
      const res = await fetch(`${redisUrl}/pipeline`, {
        method: "POST",
        headers: { Authorization: `Bearer ${redisToken}`, "Content-Type": "application/json" },
        body: JSON.stringify([["INCR", rKey], ["EXPIRE", rKey, 70]]),
        signal: AbortSignal.timeout(1500),
      });
      if (res.ok) {
        const data = (await res.json()) as Array<{ result?: number }>;
        const count = Number(data?.[0]?.result ?? 0);
        if (count > MAX_REQUESTS_PER_WINDOW) return true;
        if (count > 0) return false;
      }
    } catch {
      // fall through to in-memory limiter if Upstash is unreachable
    }
  }

  const now = Date.now();
  if (rateMap.size > 500) {
    for (const [k, v] of rateMap.entries()) {
      if (v.resetAt <= now) rateMap.delete(k);
    }
  }
  const existing = rateMap.get(ip);
  if (!existing || existing.resetAt <= now) {
    rateMap.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  if (existing.count >= MAX_REQUESTS_PER_WINDOW) return true;
  existing.count += 1;
  return false;
}

export async function POST(req: Request) {
  try {
    const origin = req.headers.get("origin");
    const host = req.headers.get("host");
    const allowedSite = process.env.NEXT_PUBLIC_SITE_URL?.trim();
    if (origin) {
      const allowed = new Set(
        [
          allowedSite,
          "https://tail-notes-solana-agent.vercel.app",
          "http://localhost:3001",
          "http://localhost:3000",
          host ? `https://${host}` : undefined,
          host ? `http://${host}` : undefined,
        ].filter((v): v is string => Boolean(v))
      );
      if (!allowed.has(origin)) {
        return Response.json({ error: "forbidden" }, { status: 403 });
      }
    }

    const forwarded = req.headers.get("x-forwarded-for") || "";
    const ip =
      req.headers.get("x-real-ip")?.trim() ||
      req.headers.get("x-vercel-forwarded-for")?.trim() ||
      forwarded.split(",")[0]?.trim() ||
      "local";

    if (await isRateLimited(ip)) {
      return Response.json({ mode: "rate-limited", error: "rate_limited", commentary: null, action: "reply" }, { status: 429 });
    }

    const body = (await req.json()) as {
      question?: string;
      title?: string;
      ledger?: Array<{ id: string; label: string; display: string; endpoint: string }>;
      universe?: Array<{
        symbol: string;
        name: string;
        price: number;
        mcap: number;
        vol24: number;
        chg24: number;
        chg7d: number | null;
      }>;
    };

    const key = (process.env.GEMINI_API_KEY || "").trim();
    if (!key) {
      return Response.json({ mode: "rule-based", commentary: null, action: "reply" });
    }

    const cleanStr = (s: string, max = 120) => s.replace(/[\r\n\t`"]/g, " ").slice(0, max);
    const rawLedger = body.ledger || [];
    const safeLedger = rawLedger.slice(0, 40).map((e) => ({
      id: cleanStr(String(e.id), 10),
      label: cleanStr(String(e.label), 80),
      display: cleanStr(String(e.display), 40),
      endpoint: cleanStr(String(e.endpoint), 80),
    }));

    const endpoint = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent";

    const safeQuestion = cleanStr(String(body.question || body.title || "Solana research"), 300);
    const isFreeform = Array.isArray(body.universe) && body.universe.length > 0;

    if (isFreeform) {
      const systemRules = `You are Tail Notes AI, a smart, friendly Solana crypto research assistant.
Respond in valid JSON with this exact schema:
{
  "action": "chat" | "market" | "search",
  "ticker": "optional token symbol/name ONLY if user is clearly asking to research a specific coin not in the data",
  "reply": "your concise response"
}
RULES:
1. If the user is greeting you, making casual conversation, asking who you are, or asking how Tail Notes works (in English or Indonesian): set "action": "chat" and reply warmly in the same language as the user. Do NOT dump market prices.
2. If the user is asking about a specific token/coin not listed in the data: set "action": "search", "ticker": "<token>", "reply": "".
3. If the user is asking about Solana market trends, top movers, volume, or comparisons: set "action": "market" and answer concisely (2-4 sentences) using ONLY exact symbols, prices, volumes, and % changes from the data. Never invent numbers.`;

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemRules }] },
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: JSON.stringify({
                    liveCoingeckoSolanaTop40: body.universe!.slice(0, 40),
                    userMessage: safeQuestion,
                  }),
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.2,
            maxOutputTokens: 400,
          },
        }),
      });

      if (!res.ok) {
        return Response.json({ mode: "rule-based", commentary: null, action: "reply" });
      }

      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const raw = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (!raw) {
        return Response.json({ mode: "rule-based", commentary: null, action: "reply" });
      }

      try {
        const parsed = JSON.parse(raw) as { action?: string; ticker?: string; reply?: string };
        return Response.json({
          mode: "gemini-llm",
          action: parsed.action || "market",
          ticker: parsed.ticker || null,
          commentary: typeof parsed.reply === "string" ? parsed.reply : null,
        });
      } catch {
        return Response.json({ mode: "rule-based", action: "reply", commentary: null });
      }
    }

    const synthesisRules = `You are Tail Notes AI, a grounded Solana crypto research analyst.
Write a crisp 2-3 sentence analyst synthesis for the user query based ONLY on the provided Evidence Ledger.
CRITICAL RULES:
- Use ONLY numbers and facts from the Evidence Ledger.
- Never invent any price, percentage, or market cap.
- Never give buy/sell/investment advice or hype claims.
- Reference evidence IDs inline like [E1], [E2] where appropriate.
- Write plain prose without markdown asterisks.`;

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: synthesisRules }] },
        contents: [
          {
            role: "user",
            parts: [{ text: JSON.stringify({ query: safeQuestion, ledger: safeLedger }) }],
          },
        ],
        generationConfig: { temperature: 0.2, maxOutputTokens: 400 },
      }),
    });

    if (!res.ok) {
      return Response.json({ mode: "rule-based", commentary: null });
    }

    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const commentary = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;

    return Response.json({
      mode: commentary ? "gemini-llm" : "rule-based",
      commentary,
      ledgerCount: rawLedger.length,
    });
  } catch {
    return Response.json({ mode: "rule-based", commentary: null });
  }
}
