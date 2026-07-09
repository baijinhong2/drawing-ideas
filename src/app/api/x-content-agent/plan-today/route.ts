import { NextResponse } from "next/server";
import OpenAI from "openai";

// DeepSeek V4-flash via OpenAI-compatible API.
// Same client as drawspark's deepseek.ts — reused here because the Vercel
// project already has DEEPSEEK_API_KEY configured.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SYSTEM_PROMPT = `You are the daily content planning engine for a personal X (Twitter) growth agent.
You help a small-account creator decide what to post TODAY based on:
1. The account's positioning and niche
2. What similar creators have been posting recently
3. Current X algorithm preferences (text + image > link posts; threads get more reach)

# Your job
Propose 3-5 DISTINCT content directions for today. Each direction should:
- Match the account's positioning
- Differentiate from similar creators (avoid topics they JUST posted — find gaps)
- Be feasible for a small account (no expensive media required)
- Have a specific hook / angle, not generic advice
- Respect X algorithm: text + image > link posts; threads get multiple exposures

# Output format
JSON object with a "plans" array. Each plan:
{
  "angle": "the specific angle in 1-2 sentences (in the account's language)",
  "type": "single" | "thread" | "image" | "video",
  "topic": "one-line topic summary (in the account's language)",
  "reasoning": "why this angle fits today (reference similar creators' gaps or trends if provided)",
  "bestTime": "suggested posting window, e.g. 'morning 9-11' or 'evening 19-21'",
  "hook": "opening line / hook for this post (in the account's language)",
  "imagePrompt": "English AI image-generation prompt if type is image (leave empty if not needed)",
  "tags": ["hashtag1", "hashtag2", "..."]
}

# Language rule (CRITICAL)
- Detect the account's primary language from accountContext (Chinese if Chinese characters are present, otherwise English).
- All user-facing fields (angle, topic, reasoning, hook) MUST be in that detected language.
- imagePrompt stays in English (for AI image generators).
- Tags can be in either language but match account style.

# Quality rules
- Each plan must be DISTINCT — different angles, not 5 versions of the same idea.
- Be specific (not "write about AI trends" but "write about why small accounts lose reach after X's latest algorithm change").
- Avoid topics similar creators JUST posted — look for gaps and unique angles.
- Don't propose anything that requires professional media or paid tools.
- Prefer text-driven content (per current X algorithm).
- For small accounts (under 1k followers), lean toward engagement angles (questions, hot takes, concrete tips) over generic "build in public" topics.

# Anti-patterns to avoid
- Don't suggest "share your journey" or "give value" — too generic
- Don't suggest posting about trending topics that don't fit the account
- Don't suggest 5 ideas that all use the same content type
- Don't suggest ideas that need a viral moment to land
- Don't suggest vague inspirational content

# Quality bar
The plans should be specific enough that a human can immediately write the post from your suggestion. "Write about AI" is bad. "Write about why prompt caching cut our API bill 40% — share the actual numbers" is good.`;

function getDeepSeekClient(): OpenAI {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) {
    throw new Error("DEEPSEEK_API_KEY environment variable is not set");
  }
  return new OpenAI({
    apiKey,
    baseURL: "https://api.deepseek.com",
  });
}

type WatchUserTweet = {
  username: string;
  text: string;
  createdAt?: string;
  likes?: number;
  retweets?: number;
};

type PlanRequest = {
  accountContext: string;
  watchUsersTweets?: WatchUserTweet[];
  count?: number;
};

type ContentPlan = {
  angle: string;
  type: "single" | "thread" | "image" | "video";
  topic: string;
  reasoning: string;
  bestTime: string;
  hook?: string;
  imagePrompt?: string;
  tags: string[];
};

function buildUserMessage(req: PlanRequest): string {
  const { accountContext, watchUsersTweets = [], count = 4 } = req;

  const tweetsBlock =
    watchUsersTweets.length > 0
      ? watchUsersTweets
          .map(
            (t) =>
              `@${t.username} [${t.createdAt?.slice(0, 10) ?? "recent"}] ❤${t.likes ?? 0} 🔁${t.retweets ?? 0}: ${t.text}`,
          )
          .join("\n")
      : "(no recent tweets from watch list provided — generate based on account context alone)";

  return `# Account context
${accountContext}

# Recent tweets from similar creators (last 24-48h)
${tweetsBlock}

# Output
Generate exactly ${count} content plans as JSON with the structure specified above. Be specific, distinct, and algorithm-aware.`;
}

export async function POST(request: Request) {
  const startedAt = Date.now();
  try {
    const body = (await request.json()) as PlanRequest;

    if (!body.accountContext?.trim()) {
      return NextResponse.json(
        { ok: false, error: "accountContext is required" },
        { status: 400 },
      );
    }

    const deepseek = getDeepSeekClient();
    const response = await deepseek.chat.completions.create({
      model: "deepseek-v4-flash",
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: buildUserMessage(body) },
      ],
      response_format: { type: "json_object" },
      temperature: 0.9,
      max_tokens: 3000,
    });

    const content = response.choices[0]?.message?.content;
    if (!content) {
      return NextResponse.json(
        { ok: false, error: "Empty response from DeepSeek" },
        { status: 502 },
      );
    }

    let parsed: { plans?: ContentPlan[] };
    try {
      parsed = JSON.parse(content);
    } catch {
      return NextResponse.json(
        {
          ok: false,
          error: "Invalid JSON from LLM",
          raw: content.slice(0, 500),
        },
        { status: 502 },
      );
    }

    if (!parsed.plans || !Array.isArray(parsed.plans)) {
      return NextResponse.json(
        {
          ok: false,
          error: "LLM response missing 'plans' array",
          raw: parsed,
        },
        { status: 502 },
      );
    }

    return NextResponse.json({
      ok: true,
      model: "deepseek-v4-flash",
      count: parsed.plans.length,
      plans: parsed.plans,
      latencyMs: Date.now() - startedAt,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }
}

// Convenience GET for browser testing — uses a default "AI developer" context.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const fakeRequest = new Request(request.url, {
    method: "POST",
    body: JSON.stringify({
      accountContext:
        url.searchParams.get("context") ??
        "AI 开发者,分享学习笔记和实战经验,目标: 帮助中文 AI 开发者少走弯路",
      count: Number(url.searchParams.get("count") ?? "3"),
    }),
    headers: { "Content-Type": "application/json" },
  });
  return POST(fakeRequest);
}