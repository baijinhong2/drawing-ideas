import { setRequestLocale } from "next-intl/server";
import type { Metadata } from "next";

type Props = { params: Promise<{ locale: string }> };

// 隐藏页面:不暴露在搜索引擎,不进 sitemap(走硬编码列表),不放导航入口
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  return {
    title: "X Content Agent",
    description: "Internal tool — not for public access.",
    robots: {
      index: false,
      follow: false,
      nocache: true,
      googleBot: { index: false, follow: false },
    },
    // 显式声明不进 hreflang(避免其他 locale 互相索引)
    alternates: {
      canonical: `/${locale}/x-content-agent`,
    },
  };
}

export default async function XContentAgentPage({ params }: Props) {
  const { locale } = await params;
  // next-intl 要求调用,即使本页不用翻译
  setRequestLocale(locale);

  const apiTestUrl = `/api/x-content-agent/test`;

  return (
    <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
      <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">
        X Content Agent
      </h1>
      <p className="mt-2 text-sm text-slate-500">
        Internal scaffold — Vercel deployment, noindex
      </p>

      <section className="mt-10 rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">网络连通性</h2>
        <p className="mt-2 text-sm text-slate-600">
          通过下方 API 测试 Vercel 海外节点 → X / Twitter 的可达性。
        </p>
        <a
          href={apiTestUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-4 inline-block rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          打开测试 API →
        </a>
      </section>

      <section className="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-6">
        <h2 className="text-sm font-semibold text-slate-900">下一步</h2>
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-slate-700">
          <li>commit + push 到 GitHub</li>
          <li>Vercel 自动部署(海外节点)</li>
          <li>访问本页 + API 确认连通</li>
          <li>验证通过后,继续完善 X-content-agent 功能</li>
        </ol>
      </section>

      <p className="mt-8 text-xs text-slate-400">
        Build target: {process.env.NODE_ENV ?? "unknown"} ·{" "}
        {process.env.VERCEL_REGION ?? "local"}
      </p>
    </div>
  );
}