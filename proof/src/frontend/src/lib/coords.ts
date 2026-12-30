export type CropBox = [number, number, number, number]

export function normalizeRotation(rot: number): number {
  const r = ((Math.round(rot) % 360) + 360) % 360
  return r === 90 || r === 180 || r === 270 ? r : 0
}

export function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v))
}

export function viewportToCanonical(
  vx: number,
  vy: number,
  vpW: number,
  vpH: number,
): { x: number; y: number } {
  if (vpW <= 0 || vpH <= 0) return { x: 0, y: 0 }
  return { x: clamp01(vx / vpW), y: clamp01(vy / vpH) }
}

export function canonicalToViewport(
  nx: number,
  ny: number,
  vpW: number,
  vpH: number,
): { x: number; y: number } {
  return { x: nx * vpW, y: ny * vpH }
}

export function formatTimecode(ms?: number | null): string {
  if (ms === undefined || ms === null || Number.isNaN(ms)) return '00:00.0'
  const totalSec = Math.max(0, ms / 1000)
  const mins = Math.floor(totalSec / 60)
  const secs = Math.floor(totalSec % 60)
  const tenths = Math.floor((totalSec - Math.floor(totalSec)) * 10)
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let i = 0
  let v = bytes
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`
}
