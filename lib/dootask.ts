import { dialog as dooDialog, download, isHosted, toast as dooToast, type DialogOkType } from "@dootask/tools"
import { toast as sonnerToast } from "sonner"

let hostedPromise: Promise<boolean> | null = null

/** 是否运行在 DooTask 里（结果缓存，只握手一次）；服务端渲染时为 false */
export function hosted(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false)
  hostedPromise ??= isHosted().catch(() => false)
  return hostedPromise
}

/** 下载：在 DooTask 里交给它下载（各端原生下载），直接用浏览器打开时新窗口打开 */
export async function downloadFile(url: string): Promise<void> {
  const absolute = new URL(url, window.location.href).href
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

/** 轻提示：在 DooTask 里走宿主轻提示，独立浏览器访问时回退到 sonner */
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

/** 宿主提示框；不在 DooTask 里或调用失败时返回 false，由调用方降级到本地弹窗 */
export async function hostAlert(options: HostDialogParams): Promise<boolean> {
  if (!(await hosted())) return false
  try {
    await dooDialog.alert({
      title: options.title || "提示",
      content: options.content,
      okText: options.okText,
      okType: options.okType,
    })
    return true
  } catch {
    return false
  }
}

/** 宿主确认框；不在 DooTask 里或调用失败时返回 null，由调用方降级到本地弹窗 */
export async function hostConfirm(options: HostDialogParams): Promise<boolean | null> {
  if (!(await hosted())) return null
  try {
    return await dooDialog.confirm({
      title: options.title || "确认",
      content: options.content,
      okText: options.okText,
      cancelText: options.cancelText,
      okType: options.okType,
    })
  } catch {
    return null
  }
}
