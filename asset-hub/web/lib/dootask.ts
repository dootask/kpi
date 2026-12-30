"use client";

import { dialog as dooDialog, isHosted, toast as dooToast, type DialogOkType } from "@dootask/tools";
import { toast as sonnerToast, type ExternalToast } from "sonner";

// @dootask/tools 适配：在 DooTask 里以微应用窗口运行时 isHosted() 为 true；
// 直接用浏览器打开（本地开发）时为 false，请求不带应用令牌，轻提示/弹窗回退到本地实现。

let hostedPromise: Promise<boolean> | null = null;

/** 是否运行在 DooTask 里（结果缓存，只握手一次；服务端渲染阶段恒为 false） */
export function hosted(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  hostedPromise ??= isHosted().catch(() => false);
  return hostedPromise;
}

type ToastKind = "success" | "error" | "warning" | "info";

function showToast(kind: ToastKind, message: string, options?: ExternalToast): void {
  void hosted().then((inHost) => {
    if (inHost) {
      return dooToast[kind](message).catch(() => {
        sonnerToast[kind](message, options);
      });
    }
    sonnerToast[kind](message, options);
  });
}

/** 轻提示：在 DooTask 里走宿主轻提示，独立浏览器访问时回退到 sonner */
export const hostToast = {
  success: (message: string, options?: ExternalToast) => showToast("success", message, options),
  error: (message: string, options?: ExternalToast) => showToast("error", message, options),
  warning: (message: string, options?: ExternalToast) => showToast("warning", message, options),
  info: (message: string, options?: ExternalToast) => showToast("info", message, options),
};

/** 宿主提示框；不在 DooTask 里或调用失败时返回 false，由调用方降级到本地弹窗 */
export async function hostAlertDialog(
  variant: "error" | "warning" | "info",
  options: { title: string; content?: string; okText?: string; okType?: DialogOkType },
): Promise<boolean> {
  if (!(await hosted())) return false;
  try {
    await dooDialog[variant](options);
    return true;
  } catch {
    return false;
  }
}

/** 宿主确认框；不在 DooTask 里或调用失败时返回 null，由调用方降级 */
export async function hostConfirmDialog(options: {
  title: string;
  content?: string;
  okText?: string;
  cancelText?: string;
  okType?: DialogOkType;
}): Promise<boolean | null> {
  if (!(await hosted())) return null;
  try {
    return await dooDialog.confirm(options);
  } catch {
    return null;
  }
}

/** 二次确认框：在 DooTask 里走宿主确认框，独立浏览器访问时回退到 window.confirm */
export async function confirmDialog(options: {
  title: string;
  content?: string;
  okText?: string;
  cancelText?: string;
  okType?: DialogOkType;
}): Promise<boolean> {
  const res = await hostConfirmDialog(options);
  if (res !== null) return res;
  if (typeof window === "undefined") return false;
  return window.confirm(options.content ? `${options.title}\n\n${options.content}` : options.title);
}
