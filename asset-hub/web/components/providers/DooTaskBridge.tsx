"use client";

import { useEffect } from "react";
import { useTheme } from "@/lib/compat/theme";
import {
  getPresentation,
  getTheme,
  getUserInfo,
  onNativeBack,
  onPresentationChange,
  onThemeChange,
} from "@dootask/tools";
import { hosted } from "@/lib/dootask";
import { connectBackLayers } from "@/lib/back-intercept";
import { connectHostLayout } from "@/lib/host-layout";
import {
  dispatchAuthEvent,
  setStoredAuth,
  setStoredLocale,
  type StoredAuth,
} from "@/lib/utils/auth-storage";

/**
 * 在 DooTask 里时同步当前用户（供界面展示与权限判断），主题实时跟随 DooTask；
 * 胶囊、安全区写成 CSS 变量（lib/host-layout）；开着弹层时返回键、侧滑、Esc 先关弹层（lib/back-intercept）
 */
export default function DooTaskBridge({ locale }: { locale?: string } = {}) {
  const { setTheme } = useTheme();
  useEffect(() => {
    let cancelled = false;
    const offs: Array<() => void> = [];

    async function sync() {
      if (!(await hosted()) || cancelled) return;
      try {
        const [theme, user, offLayout] = await Promise.all([
          getTheme(),
          getUserInfo(),
          connectHostLayout(),
        ]);
        if (cancelled) return offLayout();
        offs.push(offLayout);
        setTheme(theme);
        offs.push(
          onThemeChange(setTheme),
          connectBackLayers({ onNativeBack, onPresentationChange, getPresentation }),
        );

        const identity = (user as { identity?: unknown }).identity;
        const authPayload: StoredAuth = {
          userId: String(user.userid),
          nickname: user.nickname,
          email: user.email,
          locale,
          isSystemAdmin:
            Array.isArray(identity) && identity.includes("admin"),
        };
        setStoredAuth(authPayload);
        setStoredLocale(locale ?? null);
        dispatchAuthEvent(authPayload);
      } catch (error) {
        console.error("Failed to sync with DooTask", error);
      }
    }

    void sync();
    return () => {
      cancelled = true;
      offs.forEach((off) => off());
    };
  }, [setTheme, locale]);

  return null;
}
