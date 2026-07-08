import { NextResponse } from "next/server";

// Node.js runtime,Vercel 海外节点访问 X / Twitter
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36";

type PingResult = {
  target: string;
  /** Network reachable — TCP+TLS+HTTP roundtrip completed (status code irrelevant). */
  reachable: boolean;
  status?: number;
  latencyMs: number;
  /** Human-readable interpretation of the status code. */
  interpretation?: string;
  error?: string;
};

/**
 * Interpret HTTP status codes from X / Twitter endpoints.
 * 200/401/403/404/400 all mean the network roundtrip succeeded —
 * only DNS / TCP / TLS / timeout errors count as unreachable.
 */
function interpret(status: number): string {
  if (status === 200) return "OK — twitter-scraper style request will work";
  if (status === 401) return "Auth required (expected — network roundtrip OK)";
  if (status === 403) return "Forbidden (CDN rejection — network OK)";
  if (status === 404) return "Path not found — try a real endpoint, network OK";
  if (status === 400) return "Bad request headers — network OK";
  if (status === 302 || status === 301) return "Redirect — network OK";
  if (status >= 200 && status < 500) return `HTTP ${status} — network OK`;
  if (status >= 500) return `Server error ${status} — Twitter side issue`;
  return `HTTP ${status}`;
}

async function ping(url: string, method: "GET" | "POST" = "GET"): Promise<PingResult> {
  const start = Date.now();
  try {
    const init: RequestInit = {
      method,
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json, text/html;q=0.9",
        "Accept-Language": "en-US,en;q=0.9",
      },
      signal: AbortSignal.timeout(8000),
      redirect: "follow",
    };
    if (method === "POST") {
      (init.headers as Record<string, string>)["Content-Type"] = "application/json";
    }
    const response = await fetch(url, init);
    return {
      target: url,
      // Reaching any HTTP status means TCP+TLS succeeded → network is up.
      // Status code itself tells us whether the endpoint is useful.
      reachable: true,
      status: response.status,
      latencyMs: Date.now() - start,
      interpretation: interpret(response.status),
    };
  } catch (error) {
    return {
      target: url,
      reachable: false,
      latencyMs: Date.now() - start,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Test Vercel overseas node → X / Twitter network reachability.
 *
 * Each endpoint exercises a different code path:
 *  - api.twitter.com/1.1/guest/activate.json: the exact first call
 *    twitter-scraper makes. If this roundtrips, the whole library works.
 *  - api.fxtwitter.com: public proxy, returns JSON without auth.
 *  - x.com/ (homepage HTML): smoke test that the user-facing domain loads.
 */
export async function GET() {
  const tests: Array<Promise<PingResult>> = [
    // Exact entrypoint twitter-scraper uses; returns 401 without auth, which
    // still proves the endpoint roundtripped.
    ping("https://api.twitter.com/1.1/guest/activate.json", "POST"),
    // FxTwitter public proxy — returns JSON for any tweet URL.
    ping("https://api.fxtwitter.com/sama/status/20"),
    // X.com homepage — proves the user-facing domain is reachable.
    ping("https://x.com/"),
  ];

  const results = await Promise.all(tests);

  const allReachable = results.every((r) => r.reachable);
  // Real success criterion: the activate.json endpoint roundtrips.
  // 401 is expected without auth; anything in 2xx/3xx/4xx means it worked.
  const activateOk = results[0].reachable && (results[0].status ?? 0) < 500;

  return NextResponse.json(
    {
      status: allReachable ? (activateOk ? "ok" : "partial") : "error",
      summary: activateOk
        ? "✅ Vercel 海外节点 → Twitter 网络通,twitter-scraper 可用"
        : allReachable
          ? "⚠️  网络通但 twitter-scraper 入口异常"
          : "❌ 至少一个目标连接失败",
      environment: {
        nodeEnv: process.env.NODE_ENV,
        vercelRegion: process.env.VERCEL_REGION ?? "local",
        vercelEnv: process.env.VERCEL_ENV,
      },
      endpoints: results,
      nextStep: activateOk
        ? "可以开始用 twitter-scraper / 直接发 HTTP 请求跑数据采集了"
        : "检查 Vercel region 是否需要切换,或考虑 Apify 第三方",
      timestamp: new Date().toISOString(),
    },
    { status: allReachable ? 200 : 503 }
  );
}