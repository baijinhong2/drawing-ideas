import { NextResponse } from "next/server";

// Node.js runtime,Vercel 海外节点访问 X / Twitter
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type PingResult = {
  target: string;
  reachable: boolean;
  status?: number;
  latencyMs: number;
  error?: string;
};

/**
 * 测试从 Vercel 海外节点到 X / Twitter 的可达性。
 * 验证 X-content-agent 数据采集的网络前置条件。
 */
async function ping(url: string): Promise<PingResult> {
  const start = Date.now();
  try {
    const response = await fetch(url, {
      method: "HEAD",
      signal: AbortSignal.timeout(8000),
      redirect: "follow",
    });
    return {
      target: url,
      reachable: response.ok || (response.status >= 200 && response.status < 400),
      status: response.status,
      latencyMs: Date.now() - start,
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

export async function GET() {
  const targets = [
    "https://api.twitter.com/",
    "https://x.com/",
    "https://abs.twimg.com/",
  ];

  const results = await Promise.all(targets.map(ping));

  const allReachable = results.every((r) => r.reachable);

  return NextResponse.json(
    {
      status: allReachable ? "ok" : "partial",
      message: allReachable
        ? "Vercel 海外节点 → X / Twitter 网络通"
        : "部分目标不可达,看下方的 details",
      environment: {
        nodeEnv: process.env.NODE_ENV,
        vercelRegion: process.env.VERCEL_REGION ?? "local",
        vercelEnv: process.env.VERCEL_ENV,
      },
      targets: results,
      timestamp: new Date().toISOString(),
    },
    { status: allReachable ? 200 : 503 }
  );
}