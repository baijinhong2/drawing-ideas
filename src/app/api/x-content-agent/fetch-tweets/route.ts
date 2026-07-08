import { NextResponse } from "next/server";

// Node.js runtime, deployed on Vercel overseas node.
// Twitter frontend GraphQL — direct fetch, no Go dependency.
//
// Flow:
//   1. POST /1.1/guest/activate.json → guest_token
//   2. UserByScreenName query → rest_id (userId)
//   3. UserTweets query → tweet list

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36";

// Twitter's public bearer token (extracted from twitter.com frontend).
// Safe to embed — it's used by every web visitor.
const BEARER_TOKEN =
  "AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs=" +
  "1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA";

// GraphQL query IDs. Twitter rotates these occasionally; if a query
// starts returning errors, these are the values to check first.
const QUERY_IDS = {
  UserByScreenName: "G3KGOASz96M-Qu0nwmGXNg",
  UserTweets: "E3opETHurmVJflFsUBVuUQ",
} as const;

type GraphQLResponse<T> = {
  data?: T;
  errors?: Array<{ message: string; code?: number }>;
};

async function getGuestToken(): Promise<string> {
  const res = await fetch("https://api.twitter.com/1.1/guest/activate.json", {
    method: "POST",
    headers: {
      "User-Agent": USER_AGENT,
      Authorization: `Bearer ${BEARER_TOKEN}`,
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`guest activate failed: HTTP ${res.status}`);
  }
  const data = (await res.json()) as { guest_token?: string };
  if (!data.guest_token) {
    throw new Error("guest_token missing in activate response");
  }
  return data.guest_token;
}

/**
 * Returns authentication headers + a flag indicating which mode we're in.
 *
 * Cookie mode (preferred): richer data, real-time timeline.
 *   Set X_AUTH_TOKEN and X_CT0 as Vercel environment variables.
 *
 * Guest mode (fallback): public data only, may return "highlighted" tweets
 *   instead of latest. Works without any credentials.
 */
function getAuthMode(): {
  mode: "cookie" | "guest";
  extraHeaders: Record<string, string>;
} {
  const authToken = process.env.X_AUTH_TOKEN;
  const ct0 = process.env.X_CT0;

  if (authToken && ct0) {
    return {
      mode: "cookie",
      extraHeaders: {
        Cookie: `auth_token=${authToken}; ct0=${ct0}`,
        "X-Csrf-Token": ct0,
        "X-Twitter-Auth-Type": "OAuth2Session",
      },
    };
  }
  return { mode: "guest", extraHeaders: {} };
}

async function graphqlCall<T>(
  queryId: string,
  operationName: string,
  variables: Record<string, unknown>,
): Promise<GraphQLResponse<T>> {
  const auth = getAuthMode();
  const url =
    `https://api.twitter.com/graphql/${queryId}/${operationName}` +
    `?variables=${encodeURIComponent(JSON.stringify(variables))}`;

  const headers: Record<string, string> = {
    "User-Agent": USER_AGENT,
    Authorization: `Bearer ${BEARER_TOKEN}`,
    "Content-Type": "application/json",
    Accept: "application/json",
    ...auth.extraHeaders,
  };

  // Guest mode needs a per-request guest_token; cookie mode skips this.
  if (auth.mode === "guest") {
    headers["X-Guest-Token"] = await getGuestToken();
  }

  const res = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(10000),
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(
      `GraphQL ${operationName} failed: HTTP ${res.status} — ${text.slice(0, 200)}`,
    );
  }
  try {
    return JSON.parse(text) as GraphQLResponse<T>;
  } catch {
    throw new Error(`GraphQL ${operationName} returned non-JSON: ${text.slice(0, 200)}`);
  }
}

type UserByScreenNameData = {
  user?: {
    result?: {
      rest_id?: string;
      legacy?: { name?: string; screen_name?: string; description?: string };
    };
  };
};

type UserTweetsData = {
  user?: {
    result?: {
      timeline_v2?: {
        timeline?: {
          instructions?: Array<{
            type?: string;
            entries?: Array<{
              content?: {
                itemContent?: {
                  tweet_results?: {
                    result?: {
                      rest_id?: string;
                      legacy?: {
                        full_text?: string;
                        created_at?: string;
                        favorite_count?: number;
                        retweet_count?: number;
                        reply_count?: number;
                        quote_count?: number;
                        lang?: string;
                      };
                      views?: { count?: string };
                    };
                  };
                };
              };
            }>;
          }>;
        };
      };
    };
  };
};

export async function POST(request: Request) {
  const startedAt = Date.now();
  try {
    const body = (await request.json()) as {
      username?: string;
      count?: number;
    };
    const username = body.username?.replace(/^@/, "").trim();
    const count = Math.min(Math.max(body.count ?? 10, 1), 50);

    if (!username) {
      return NextResponse.json(
        { ok: false, error: "username is required" },
        { status: 400 },
      );
    }

    // Step 1: resolve username → userId
    const userRes = await graphqlCall<UserByScreenNameData>(
      QUERY_IDS.UserByScreenName,
      "UserByScreenName",
      {
        screen_name: username,
        withSafetyModeUserFields: true,
      },
    );
    const userResult = userRes.data?.user?.result;
    const userId = userResult?.rest_id;
    if (!userId) {
      return NextResponse.json(
        {
          ok: false,
          error: "user not found or username incorrect",
          username,
          graphqlErrors: userRes.errors,
        },
        { status: 404 },
      );
    }

    // Step 2: fetch timeline
    const tweetsRes = await graphqlCall<UserTweetsData>(
      QUERY_IDS.UserTweets,
      "UserTweets",
      {
        userId,
        count,
        includePromotedContent: false,
        withQuickPromoteEligibilityTweetFields: true,
        withVoice: true,
        withV2Timeline: true,
      },
    );

    // Parse tweets from the nested timeline_v2 instructions
    const instructions =
      tweetsRes.data?.user?.result?.timeline_v2?.timeline?.instructions ?? [];
    const tweets: Array<{
      id: string;
      text: string;
      createdAt: string | undefined;
      metrics: {
        likes: number;
        retweets: number;
        replies: number;
        quotes: number;
        views: number;
      };
      lang: string | undefined;
    }> = [];

    for (const instruction of instructions) {
      if (instruction.type !== "TimelineAddEntries") continue;
      for (const entry of instruction.entries ?? []) {
        const t = entry?.content?.itemContent?.tweet_results?.result;
        if (!t?.legacy) continue;
        tweets.push({
          id: t.rest_id ?? "",
          text: t.legacy.full_text ?? "",
          createdAt: t.legacy.created_at,
          metrics: {
            likes: t.legacy.favorite_count ?? 0,
            retweets: t.legacy.retweet_count ?? 0,
            replies: t.legacy.reply_count ?? 0,
            quotes: t.legacy.quote_count ?? 0,
            views: Number(t.views?.count ?? 0),
          },
          lang: t.legacy.lang,
        });
        if (tweets.length >= count) break;
      }
      if (tweets.length >= count) break;
    }

    return NextResponse.json({
      ok: true,
      authMode: getAuthMode().mode,
      username,
      userId,
      profile: {
        name: userResult?.legacy?.name,
        screenName: userResult?.legacy?.screen_name,
        description: userResult?.legacy?.description,
      },
      fetched: tweets.length,
      tweets,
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

// Allow GET for quick browser testing
export async function GET(request: Request) {
  const url = new URL(request.url);
  const username = url.searchParams.get("username") ?? "sama";
  const count = Number(url.searchParams.get("count") ?? "5");

  const fakeRequest = new Request(request.url, {
    method: "POST",
    body: JSON.stringify({ username, count }),
    headers: { "Content-Type": "application/json" },
  });
  return POST(fakeRequest);
}