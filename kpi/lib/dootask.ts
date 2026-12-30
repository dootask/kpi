import { dialog as dooDialog, download, isHosted, toast as dooToast, type DialogOkType } from "@dootask/tools"
import { toast as sonnerToast } from "sonner"

let hostedPromise: Promise<boolean> | null = null

/** 是否运行在宿主环境（结果缓存，只握手一次）；服务端渲染时为 false */
export function hosted(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false)
  hostedPromise ??= isHosted().catch(() => false)
  return hostedPromise
}

/** 下载：在宿主里交给原生下载，独立浏览器新窗口打开 */
export async function downloadFile(url: string): Promise<void> {
  const absolute = new URL(url, window.location.origin).href
  if (await hosted()) {
    await download(absolute)
    return
  }
  window.open(absolute, "_blank")
}

type ToastKind = "success" | "error" | "warning" | "info"

function showToast(kind: ToastKind, text: string): void {
  void hosted().then(inHost => {
    if (inHost) {
      return dooToast[kind](text).catch(() => {
        sonnerToast[kind](text)
      })
    }
    sonnerToast[kind](text)
  })
}

/** 轻提示：在宿主里走宿主轻提示，独立浏览器访问时回退到 sonner */
export const toast = {
  success: (text: string) => showToast("success", text),
  error: (text: string) => showToast("error", text),
  warning: (text: string) => showToast("warning", text),
  info: (text: string) => showToast("info", text),
}

export interface HostDialogParams {
  title?: string
  content?: string
  okText?: string
  cancelText?: string
  okType?: DialogOkType
}

/** 统一提示框：优先走 @dootask/tools dialog.alert，非宿主环境兜底 window.alert */
export async function alertAction(options: HostDialogParams): Promise<void> {
  const title = options.title || "提示"
  const content = options.content || ""
  if (await hosted()) {
    try {
      await dooDialog.alert({
        title,
        content,
        okText: options.okText,
        okType: options.okType ?? "primary",
      })
      return
    } catch {
      // fall through to browser native alert
    }
  }
  if (typeof window !== "undefined") {
    window.alert(content ? `${title}\n\n${content}` : title)
  }
}

/** 统一二次确认框：一律走 @dootask/tools dialog.confirm，非宿主环境兜底 window.confirm */
export async function confirmAction(options: HostDialogParams): Promise<boolean> {
  const title = options.title || "确认"
  const content = options.content || ""
  if (await hosted()) {
    try {
      return await dooDialog.confirm({
        title,
        content,
        okText: options.okText,
        cancelText: options.cancelText,
        okType: options.okType ?? "primary",
      })
    } catch {
      // fall through to browser native confirm
    }
  }
  if (typeof window !== "undefined") {
    return window.confirm(content ? `${title}\n\n${content}` : title)
  }
  return false
}
