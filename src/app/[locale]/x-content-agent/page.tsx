'use client';

import { useEffect, useState } from 'react';

type Plan = {
  angle: string;
  type: 'single' | 'thread' | 'image' | 'video';
  topic: string;
  reasoning: string;
  bestTime: string;
  hook?: string;
  imagePrompt?: string;
  tags: string[];
};

type WatchUserTweet = {
  username: string;
  text: string;
  createdAt?: string;
  likes?: number;
  retweets?: number;
};

type FetchStatus = {
  status: 'idle' | 'checking' | 'ok' | 'error';
  message?: string;
};

type WatchTweet = {
  username: string;
  text: string;
  likes: number;
  retweets: number;
  createdAt?: string;
};

const STORAGE_KEY = 'xca-config-v1';

export default function XContentAgentPage() {
  // ─── Inputs ─────────────────────────────────────────────────────────────
  const [accountContext, setAccountContext] = useState('');
  const [watchUsers, setWatchUsers] = useState<string[]>([]);
  const [newUser, setNewUser] = useState('');
  const [count, setCount] = useState(4);

  // ─── Outputs ────────────────────────────────────────────────────────────
  const [plans, setPlans] = useState<Plan[]>([]);
  const [watchTweets, setWatchTweets] = useState<WatchTweet[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [latency, setLatency] = useState(0);
  const [model, setModel] = useState('');

  // ─── Status ─────────────────────────────────────────────────────────────
  const [fetchStatus, setFetchStatus] = useState<FetchStatus>({ status: 'idle' });
  const [planStatus, setPlanStatus] = useState<FetchStatus>({ status: 'idle' });

  // ─── Persist form state in localStorage ────────────────────────────────
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const cfg = JSON.parse(saved) as {
          accountContext?: string;
          watchUsers?: string[];
          count?: number;
        };
        setAccountContext(cfg.accountContext ?? '');
        setWatchUsers(cfg.watchUsers ?? []);
        setCount(cfg.count ?? 4);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ accountContext, watchUsers, count }),
      );
    } catch {
      // ignore quota errors
    }
  }, [accountContext, watchUsers, count]);

  // ─── Health checks on first load ────────────────────────────────────────
  useEffect(() => {
    void (async () => {
      setFetchStatus({ status: 'checking' });
      try {
        const r = await fetch('/api/x-content-agent/test');
        const j = await r.json();
        if (j.status === 'ok') {
          setFetchStatus({ status: 'ok', message: `网络通 · ${j.environment?.vercelRegion ?? '?'}` });
        } else {
          setFetchStatus({ status: 'error', message: j.message ?? 'fetch 异常' });
        }
      } catch (e) {
        setFetchStatus({ status: 'error', message: e instanceof Error ? e.message : String(e) });
      }
    })();
  }, []);

  // ─── Helpers ────────────────────────────────────────────────────────────
  function addUser() {
    const u = newUser.trim().replace(/^@/, '');
    if (!u) return;
    if (watchUsers.includes(u)) {
      setNewUser('');
      return;
    }
    setWatchUsers([...watchUsers, u]);
    setNewUser('');
  }

  function removeUser(u: string) {
    setWatchUsers(watchUsers.filter((x) => x !== u));
  }

  async function fetchWatchTweets(): Promise<WatchUserTweet[]> {
    const out: WatchUserTweet[] = [];
    const display: WatchTweet[] = [];
    for (const username of watchUsers.slice(0, 5)) {
      try {
        const r = await fetch(`/api/x-content-agent/fetch-tweets?username=${encodeURIComponent(username)}&count=5`);
        const j = await r.json();
        if (j.ok && j.tweets) {
          for (const t of j.tweets as Array<{
            text: string;
            createdAt?: string;
            metrics: { likes: number; retweets: number };
          }>) {
            out.push({
              username,
              text: t.text,
              createdAt: t.createdAt,
              likes: t.metrics.likes,
              retweets: t.metrics.retweets,
            });
            display.push({
              username,
              text: t.text,
              createdAt: t.createdAt,
              likes: t.metrics.likes,
              retweets: t.metrics.retweets,
            });
          }
        }
      } catch (e) {
        console.warn(`[fetch] ${username} failed:`, e);
      }
    }
    setWatchTweets(display);
    return out;
  }

  async function generate() {
    if (!accountContext.trim()) {
      setError('请先填写账号定位');
      return;
    }
    setLoading(true);
    setError('');
    setPlans([]);
    setPlanStatus({ status: 'checking' });
    try {
      const tweets = await fetchWatchTweets();
      const r = await fetch('/api/x-content-agent/plan-today', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountContext,
          watchUsersTweets: tweets,
          count,
        }),
      });
      const j = await r.json();
      if (j.ok) {
        setPlans(j.plans);
        setLatency(j.latencyMs);
        setModel(j.model);
        setPlanStatus({ status: 'ok', message: `生成 ${j.count} 条 · ${j.latencyMs}ms` });
      } else {
        setError(j.error ?? '生成失败');
        setPlanStatus({ status: 'error', message: j.error ?? '生成失败' });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      setPlanStatus({ status: 'error', message: msg });
    } finally {
      setLoading(false);
    }
  }

  async function copyToClipboard(text: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // fallback
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
  }

  // ─── Render ─────────────────────────────────────────────────────────────
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      {/* Header */}
      <div className="mb-8">
        <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">
          X 内容规划助手
        </h1>
        <p className="mt-2 text-sm text-slate-500">
          内部工具 · 基于 DeepSeek V4-flash · 隐藏页(noindex)
        </p>
      </div>

      {/* Status bar */}
      <div className="mb-6 flex flex-wrap gap-2 text-xs">
        <StatusPill
          label="Twitter 数据采集"
          status={fetchStatus.status}
          detail={fetchStatus.message}
        />
        <StatusPill
          label="LLM 规划生成"
          status={planStatus.status}
          detail={planStatus.message}
        />
        {model && (
          <span className="inline-flex items-center rounded-full bg-slate-100 px-3 py-1 text-slate-700">
            model: {model}
          </span>
        )}
      </div>

      {/* Account context */}
      <section className="mb-6 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <label className="mb-2 block text-sm font-semibold text-slate-900">
          1. 账号定位
        </label>
        <p className="mb-3 text-xs text-slate-500">
          用 1-2 句话描述这个账号:你做什么、给谁看、提供什么价值。
        </p>
        <textarea
          className="w-full rounded-md border border-slate-300 bg-slate-50 p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-200"
          rows={3}
          placeholder="例:AI 独立开发者,分享产品实战经验 + 工具评测,目标帮助中文开发者选对工具少走弯路"
          value={accountContext}
          onChange={(e) => setAccountContext(e.target.value)}
        />
      </section>

      {/* Watch users */}
      <section className="mb-6 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <label className="mb-2 block text-sm font-semibold text-slate-900">
          2. 相似博主 <span className="font-normal text-slate-500">(1-5 个,会拉取他们最近推文作为参考)</span>
        </label>
        <div className="mb-3 flex gap-2">
          <input
            type="text"
            className="flex-1 rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-200"
            placeholder="@username"
            value={newUser}
            onChange={(e) => setNewUser(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addUser();
              }
            }}
          />
          <button
            type="button"
            onClick={addUser}
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            添加
          </button>
        </div>
        {watchUsers.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {watchUsers.map((u) => (
              <span
                key={u}
                className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-700"
              >
                @{u}
                <button
                  type="button"
                  onClick={() => removeUser(u)}
                  className="ml-1 text-slate-400 hover:text-slate-700"
                  aria-label={`remove ${u}`}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-400">还没添加。可以留空,LLM 会基于账号定位生成。</p>
        )}
      </section>

      {/* Generate */}
      <section className="mb-8 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-4">
          <div>
            <label className="block text-sm font-semibold text-slate-900">3. 生成今日规划</label>
            <p className="mt-1 text-xs text-slate-500">
              会自动拉取博主最新推文,基于账号定位生成内容方向。
            </p>
          </div>
          <div className="flex items-center gap-3">
            <label className="text-xs text-slate-500">条数</label>
            <select
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm"
            >
              {[3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
        </div>
        <button
          type="button"
          onClick={generate}
          disabled={loading || !accountContext.trim()}
          className="mt-4 w-full rounded-md bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          {loading ? '生成中… (10-15 秒)' : '生成今日规划'}
        </button>
        {error && (
          <p className="mt-3 rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {error}
          </p>
        )}
      </section>

      {/* Watch tweets snapshot */}
      {watchTweets.length > 0 && (
        <section className="mb-8 rounded-lg border border-slate-200 bg-slate-50 p-4">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
            参考的最近推文 ({watchTweets.length})
          </h2>
          <div className="space-y-2">
            {watchTweets.slice(0, 8).map((t, i) => (
              <div key={i} className="rounded-md bg-white p-3 text-xs">
                <div className="mb-1 flex items-center justify-between">
                  <span className="font-medium text-slate-700">@{t.username}</span>
                  <span className="text-slate-400">
                    ❤{t.likes} 🔁{t.retweets}
                  </span>
                </div>
                <p className="line-clamp-2 text-slate-600">{t.text}</p>
              </div>
            ))}
            {watchTweets.length > 8 && (
              <p className="text-xs text-slate-400">…还有 {watchTweets.length - 8} 条</p>
            )}
          </div>
        </section>
      )}

      {/* Plans */}
      {plans.length > 0 && (
        <section>
          <h2 className="mb-4 text-lg font-semibold text-slate-900">
            今日规划 ({plans.length} 条)
          </h2>
          <div className="space-y-4">
            {plans.map((p, i) => (
              <PlanCard
                key={i}
                index={i + 1}
                plan={p}
                onCopy={copyToClipboard}
              />
            ))}
          </div>
        </section>
      )}

      {!loading && plans.length === 0 && !error && (
        <p className="text-center text-sm text-slate-400">
          填写账号定位后点"生成",AI 会给你今天的内容方向。
        </p>
      )}
    </div>
  );
}

// ─── Sub-components ────────────────────────────────────────────────────────

function StatusPill({
  label,
  status,
  detail,
}: {
  label: string;
  status: FetchStatus['status'];
  detail?: string;
}) {
  const dotColor =
    status === 'ok'
      ? 'bg-emerald-500'
      : status === 'checking'
        ? 'bg-amber-400 animate-pulse'
        : status === 'error'
          ? 'bg-rose-500'
          : 'bg-slate-300';
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-slate-700">
      <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
      {label}
      {detail && <span className="text-slate-400">· {detail}</span>}
    </span>
  );
}

const TYPE_LABEL: Record<Plan['type'], string> = {
  single: '单条推文',
  thread: 'Thread 串文',
  image: '图推文',
  video: '视频',
};

const TYPE_COLOR: Record<Plan['type'], string> = {
  single: 'bg-slate-900 text-white',
  thread: 'bg-indigo-600 text-white',
  image: 'bg-emerald-600 text-white',
  video: 'bg-amber-500 text-white',
};

function PlanCard({
  index,
  plan,
  onCopy,
}: {
  index: number;
  plan: Plan;
  onCopy: (text: string) => void | Promise<void>;
}) {
  const fullText = `${plan.hook ?? plan.angle}\n\n${plan.imagePrompt ? `🖼 ${plan.imagePrompt}\n` : ''}${plan.tags.map((t) => `#${t}`).join(' ')}`.trim();

  return (
    <article className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <header className="mb-3 flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">
            {index}
          </span>
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TYPE_COLOR[plan.type]}`}>
            {TYPE_LABEL[plan.type]}
          </span>
          <span className="text-xs text-slate-500">⏰ {plan.bestTime}</span>
        </div>
        <button
          type="button"
          onClick={() => onCopy(fullText)}
          className="rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50"
        >
          复制
        </button>
      </header>

      <h3 className="text-base font-semibold text-slate-900">{plan.topic}</h3>

      <div className="mt-3 space-y-2 text-sm text-slate-700">
        <Field label="角度" value={plan.angle} />
        {plan.hook && <Field label="Hook" value={plan.hook} highlight />}
        <Field label="理由" value={plan.reasoning} muted />
        {plan.imagePrompt && <Field label="配图 prompt (英文)" value={plan.imagePrompt} mono />}
      </div>

      {plan.tags.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {plan.tags.map((t) => (
            <span
              key={t}
              className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-700"
            >
              #{t}
            </span>
          ))}
        </div>
      )}
    </article>
  );
}

function Field({
  label,
  value,
  highlight,
  muted,
  mono,
}: {
  label: string;
  value: string;
  highlight?: boolean;
  muted?: boolean;
  mono?: boolean;
}) {
  return (
    <div className="flex gap-2">
      <span className="shrink-0 text-xs font-medium text-slate-500">{label}</span>
      <p
        className={[
          'flex-1',
          mono && 'font-mono text-xs',
          muted && 'text-slate-600',
          highlight && 'rounded-md bg-amber-50 px-2 py-1 font-medium text-amber-900',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {value}
      </p>
    </div>
  );
}