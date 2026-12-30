// 统一的轻提示：在 DooTask 里走它的原生 toast；直接用浏览器打开（独立模式）时降级到控制台。
import { hostedTools } from '#/lib/dootask'

type MessageKind = 'success' | 'error' | 'warning' | 'info'

async function show(kind: MessageKind, text: string): Promise<void> {
  const tools = await hostedTools()
  if (!tools) {
    console.log(`[${kind}] ${text}`)
    return
  }
  await tools.toast[kind](text)
}

export const messageSuccess = (text: string) => show('success', text)
export const messageError = (text: string) => show('error', text)
export const messageWarning = (text: string) => show('warning', text)
export const messageInfo = (text: string) => show('info', text)
