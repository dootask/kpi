// 浏览器侧文件下载助手：把生成的 Blob 以「直链」方式触发下载。
// 导出全部走纯客户端生成（数据已由鉴权过的 api() 取回），本地 Blob 没有可交给 DooTask 的地址，
// 故用 a[download] 直链。
// 仅在浏览器事件回调里调用，SSR 阶段不会触达。
export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
