import { download, isHosted } from "@dootask/tools"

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
