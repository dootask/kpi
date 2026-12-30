function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`
}

export function todayIsoDate(): string {
  const d = new Date()
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

export function currentIsoMonth(): string {
  const d = new Date()
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`
}

export function shiftIsoMonth(ym: string, delta: number): string {
  const [yStr, mStr] = ym.split('-')
  const y = Number(yStr) || new Date().getFullYear()
  const m = Number(mStr) || new Date().getMonth() + 1
  const dt = new Date(y, m - 1 + delta, 1)
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}`
}

export function startOfDayMs(date: Date): number {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0)
  return d.getTime()
}

export function startOfWeekMs(date: Date): number {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const day = d.getDay()
  const diffToMon = day === 0 ? -6 : 1 - day
  d.setDate(d.getDate() + diffToMon)
  return d.getTime()
}

export function toDatetimeLocalValue(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

export function parseDatetimeLocalValue(val: string): number {
  if (!val) return 0
  const ts = new Date(val).getTime()
  return Number.isFinite(ts) ? ts : 0
}

export function formatTimeHM(ms: number): string {
  if (!ms) return '--:--'
  const d = new Date(ms)
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

export function formatDateShort(ms: number): string {
  if (!ms) return '-'
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

export function formatDateTimeShort(ms: number): string {
  if (!ms) return '-'
  const d = new Date(ms)
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

export function formatDateTimeFull(ms: number): string {
  if (!ms) return '-'
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

export function formatMoney(amount: number, compact = false): string {
  const val = Number(amount) || 0
  if (compact && Math.abs(val) >= 10000) {
    return `¥${(val / 10000).toFixed(2)}万`
  }
  return `¥${val.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export function formatKm(km: number): string {
  return `${(Number(km) || 0).toLocaleString('zh-CN')} km`
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const res = String(reader.result || '')
      const comma = res.indexOf(',')
      resolve(comma >= 0 ? res.slice(comma + 1) : res)
    }
    reader.onerror = () => reject(new Error('读取文件失败'))
    reader.readAsDataURL(file)
  })
}
