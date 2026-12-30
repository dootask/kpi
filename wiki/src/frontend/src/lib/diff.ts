export interface DiffLine {
  type: 'same' | 'added' | 'removed'
  oldLine?: number
  newLine?: number
  text: string
}

export interface DiffResult {
  lines: Array<DiffLine>
  addedCount: number
  removedCount: number
}

/**
 * 纯函数行级 LCS Diff（红绿对比历史版本与当前版本）
 */
export function computeLineDiff(oldText: string, newText: string): DiffResult {
  const a = oldText.replace(/\r\n?/g, '\n').split('\n')
  const b = newText.replace(/\r\n?/g, '\n').split('\n')
  const m = a.length
  const n = b.length

  // Guard extreme docs (> 1200 lines) with fast fallback
  if (m * n > 1_500_000) {
    const lines: Array<DiffLine> = []
    let addedCount = 0
    let removedCount = 0
    const maxLen = Math.max(m, n)
    for (let i = 0; i < maxLen; i++) {
      if (i < m && i < n && a[i] === b[i]) {
        lines.push({ type: 'same', oldLine: i + 1, newLine: i + 1, text: a[i] })
      } else {
        if (i < m) {
          lines.push({ type: 'removed', oldLine: i + 1, text: a[i] })
          removedCount++
        }
        if (i < n) {
          lines.push({ type: 'added', newLine: i + 1, text: b[i] })
          addedCount++
        }
      }
    }
    return { lines, addedCount, removedCount }
  }

  const dp: Array<Int32Array> = Array.from(
    { length: m + 1 },
    () => new Int32Array(n + 1),
  )
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1]
      }
    }
  }

  const lines: Array<DiffLine> = []
  let i = 0
  let j = 0
  let addedCount = 0
  let removedCount = 0
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      lines.push({ type: 'same', oldLine: i + 1, newLine: j + 1, text: a[i] })
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({ type: 'removed', oldLine: i + 1, text: a[i] })
      removedCount++
      i++
    } else {
      lines.push({ type: 'added', newLine: j + 1, text: b[j] })
      addedCount++
      j++
    }
  }
  while (i < m) {
    lines.push({ type: 'removed', oldLine: i + 1, text: a[i] })
    removedCount++
    i++
  }
  while (j < n) {
    lines.push({ type: 'added', newLine: j + 1, text: b[j] })
    addedCount++
    j++
  }

  return { lines, addedCount, removedCount }
}
