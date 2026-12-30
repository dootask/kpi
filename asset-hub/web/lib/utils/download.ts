"use client";

import { download } from "@dootask/tools";
import { hosted, hostToast } from "@/lib/dootask";
import { getApiClient } from "@/lib/http/client";
import { getStoredAuth, getStoredLocale } from "@/lib/utils/auth-storage";

/**
 * 下载插件接口返回的文件：先带应用令牌换一个 60 秒有效的下载链接（服务端 lib/server/download-link），
 * 在 DooTask 里交给它下载（各端原生下载），直接用浏览器打开时新窗口打开。
 */
export async function downloadWithDooTask(href: string) {
  if (!href) return;
  const locale = getStoredAuth()?.locale ?? getStoredLocale();
  try {
    const target = new URL(href, window.location.origin);
    if (!target.searchParams.get("lang")) {
      target.searchParams.set("lang", locale === "zh" ? "zh" : "en");
    }
    const client = await getApiClient();
    const { data } = await client.post<{ data: { url: string } }>(
      "/apps/asset-hub/api/downloads",
      { path: `${target.pathname}${target.search}` },
    );
    const url = new URL(data.data.url, window.location.origin).toString();
    if (await hosted()) {
      await download(url);
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  } catch (error) {
    console.error("Download failed", error);
    hostToast.error(locale === "zh" ? "下载失败，请稍后重试" : "Download failed, please try again");
  }
}
