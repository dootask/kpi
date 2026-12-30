"use client";

import axios, { type AxiosInstance } from "axios";
import { getAppToken } from "@dootask/tools";
import { hosted } from "@/lib/dootask";
import { getStoredAuth, getStoredLocale } from "@/lib/utils/auth-storage";

let browserClient: AxiosInstance | null = null;

/**
 * 请求插件自己的接口：在 DooTask 里带上应用令牌（Authorization: Bearer），
 * 后端据此向 DooTask 验明当前用户；x-user-locale 只用于决定通知文案的语言。
 */
function createBrowserClient(): AxiosInstance {
  const client = axios.create({ baseURL: window.location.origin });
  client.interceptors.request.use(async (config) => {
    if (!config.headers.has("Authorization") && (await hosted())) {
      config.headers.set("Authorization", `Bearer ${await getAppToken()}`);
    }
    const locale = getStoredAuth()?.locale ?? getStoredLocale() ?? "en";
    if (!config.headers.has("x-user-locale")) {
      config.headers.set("x-user-locale", locale);
    }
    return config;
  });
  return client;
}

export async function getApiClient(): Promise<AxiosInstance> {
  if (typeof window === "undefined") {
    throw new Error("getApiClient 只能在浏览器端调用");
  }
  browserClient ??= createBrowserClient();
  return browserClient;
}
