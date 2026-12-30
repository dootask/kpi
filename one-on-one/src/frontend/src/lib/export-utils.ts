import type { Locale } from '@/lib/i18n'
import type {
  ActionItem,
  AgendaItem,
  PairSummary,
  ReviewReportResponse,
  SessionCheckin,
  SessionRecord,
} from '@/lib/types'

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fallback below
    }
  }
  if (typeof document === 'undefined') return false
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.top = '-9999px'
    ta.style.left = '-9999px'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

/**
 * Generates clean single-session Markdown minutes on client (strictly excluding private notes).
 */
export function formatSessionMinutesMarkdown(params: {
  locale: Locale
  pair: PairSummary
  session: SessionRecord
  agendas: Array<AgendaItem>
  actions: Array<ActionItem>
  checkin?: SessionCheckin | null
}): string {
  const { locale, pair, session, agendas, actions, checkin } = params
  const isZh = locale === 'zh'
  const statusMap: Record<string, string> = isZh
    ? { scheduled: '已预约', in_progress: '进行中', completed: '已完成' }
    : { scheduled: 'Scheduled', in_progress: 'In Progress', completed: 'Completed' }

  const lines: Array<string> = []
  lines.push(`# ${session.title}`)
  lines.push('')
  lines.push(
    isZh
      ? `- **谈话日期**：${session.sessionDate}`
      : `- **Session Date**: ${session.sessionDate}`,
  )
  lines.push(
    isZh
      ? `- **状态**：${statusMap[session.status] ?? session.status}`
      : `- **Status**: ${statusMap[session.status] ?? session.status}`,
  )
  lines.push(
    isZh
      ? `- **参与人**：${pair.managerName}（主管） / ${pair.memberName}（成员）`
      : `- **Participants**: ${pair.managerName} (Manager) / ${pair.memberName} (Member)`,
  )
  lines.push('')

  if (session.summary.trim()) {
    lines.push(isZh ? '## 共识摘要' : '## Shared Summary')
    lines.push('')
    lines.push(session.summary.trim())
    lines.push('')
  }

  if (checkin && checkin.submittedAt) {
    const answered = checkin.questions
      .map((q, idx) => ({ q, a: (checkin.answers[idx] || '').trim() }))
      .filter((x) => x.a)
    if (answered.length > 0) {
      lines.push(isZh ? '## 会前异步收集' : '## Pre-Meeting Async Check-in')
      lines.push('')
      for (const row of answered) {
        lines.push(`- **${row.q}**: ${row.a}`)
      }
      lines.push('')
    }
  }

  lines.push(isZh ? '## 协同议题与讨论纪要' : '## Collaborative Agenda & Notes')
  lines.push('')
  if (agendas.length === 0) {
    lines.push(isZh ? '_暂无议题_' : '_No agenda items_')
  } else {
    for (const ag of agendas) {
      const box = ag.discussed ? '[x]' : '[ ]'
      lines.push(`- ${box} **${ag.title}** (${ag.authorName})`)
      if (ag.notes.trim()) {
        lines.push(
          isZh
            ? `  - 纪要：${ag.notes.trim()}`
            : `  - Notes: ${ag.notes.trim()}`,
        )
      }
    }
  }
  lines.push('')

  lines.push(isZh ? '## 行动项追踪' : '## Action Items')
  lines.push('')
  if (actions.length === 0) {
    lines.push(isZh ? '_暂无行动项_' : '_No action items_')
  } else {
    for (const act of actions) {
      const box = act.status === 'done' ? '[x]' : '[ ]'
      const parts = [
        isZh ? `负责人：${act.ownerName}` : `Owner: ${act.ownerName}`,
      ]
      if (act.dueDate) {
        parts.push(isZh ? `截止：${act.dueDate}` : `Due: ${act.dueDate}`)
      }
      if (act.rolloverCount > 0 && act.rolledFromDate) {
        parts.push(
          isZh
            ? `滚入自 ${act.rolledFromDate}`
            : `Rolled from ${act.rolledFromDate}`,
        )
      }
      lines.push(`- ${box} ${act.title} — ${parts.join(' · ')}`)
    }
  }

  return lines.join('\n')
}

/**
 * Generates localized review report Markdown (strictly excluding private notes).
 */
export function formatReviewReportMarkdown(
  report: ReviewReportResponse,
  locale: Locale,
): string {
  if (locale === 'zh' && report.markdown) return report.markdown

  const catLabels: Record<string, string> = {
    milestone: 'Milestones',
    recognition: 'Recognitions',
    skill: 'Skill Growth',
    career: 'Career Development',
    review: 'Periodic Reviews',
  }
  const lines: Array<string> = []
  lines.push(`# 1-on-1 Growth Review Report (${report.pair.memberName})`)
  lines.push('')
  lines.push(`- **Period**: ${report.fromDate} to ${report.toDate}`)
  lines.push(
    `- **Pair**: ${report.pair.managerName} (Manager) / ${report.pair.memberName} (Member)`,
  )
  lines.push(
    `- **Privacy Notice**: Compiled exclusively from shared agendas, action items, pulse check-ins, and growth logs. All personal private notes are automatically excluded.`,
  )
  lines.push('')
  lines.push('## Key Metrics')
  lines.push('')
  lines.push('| Metric | Value |')
  lines.push('|---|---|')
  lines.push(`| Total Sessions | ${report.sessionCount} |`)
  lines.push(
    `| Action Completion | ${report.completedActionCount} / ${report.totalActionCount} (${report.completionRate}%) |`,
  )
  lines.push(
    `| Average Mood | ${report.avgMoodScore !== null ? `${report.avgMoodScore} / 5` : 'N/A'} |`,
  )
  lines.push(
    `| Workload Distribution | Light ${report.workloadDistribution.light} · Balanced ${report.workloadDistribution.balanced} · Heavy ${report.workloadDistribution.heavy} · Overloaded ${report.workloadDistribution.overloaded} |`,
  )
  lines.push(`| Growth Records | ${report.growthRecords.length} |`)
  lines.push('')

  lines.push('## Growth Timeline by Category')
  lines.push('')
  if (report.growthRecords.length === 0) {
    lines.push('_No growth records in this period_')
    lines.push('')
  } else {
    for (const cat of [
      'milestone',
      'recognition',
      'skill',
      'career',
      'review',
    ] as const) {
      const items = report.growthRecords.filter((g) => g.category === cat)
      if (items.length === 0) continue
      lines.push(`### ${catLabels[cat]}`)
      lines.push('')
      for (const g of items) {
        lines.push(`- **[${g.recordDate}] ${g.title}**`)
        if (g.description.trim()) {
          lines.push(`  - ${g.description.trim()}`)
        }
      }
      lines.push('')
    }
  }

  lines.push('## Core Session Highlights')
  lines.push('')
  if (report.sessionHighlights.length === 0) {
    lines.push('_No sessions in this period_')
  } else {
    for (const h of report.sessionHighlights) {
      lines.push(`### ${h.sessionDate} · ${h.title}`)
      lines.push('')
      lines.push(
        `- Agendas: ${h.discussedCount}/${h.agendaCount} discussed · Actions: ${h.completedActionCount} done / ${h.openActionCount} open`,
      )
      if (h.summary.trim()) {
        lines.push(`- Summary: ${h.summary.trim()}`)
      }
      lines.push('')
    }
  }

  return lines.join('\n')
}

/**
 * Triggers clean A4 PDF printing via a hidden iframe (works reliably inside HTTPS micro-app iframes
 * and always prints with crisp light-mode A4 typography even when the UI is in dark mode).
 */
export function printReviewReportA4(
  report: ReviewReportResponse,
  locale: Locale,
): void {
  if (typeof document === 'undefined') return
  const isZh = locale === 'zh'
  const catLabels: Record<string, string> = isZh
    ? {
        milestone: '里程碑',
        recognition: '认可表扬',
        skill: '能力提升',
        career: '职业发展',
        review: '阶段复盘',
      }
    : {
        milestone: 'Milestones',
        recognition: 'Recognitions',
        skill: 'Skill Growth',
        career: 'Career Development',
        review: 'Periodic Reviews',
      }

  const growthSectionsHtml = (
    ['milestone', 'recognition', 'skill', 'career', 'review'] as const
  )
    .map((cat) => {
      const items = report.growthRecords.filter((g) => g.category === cat)
      if (items.length === 0) return ''
      return `
        <div class="cat-group">
          <h3>${escapeHtml(catLabels[cat])} (${items.length})</h3>
          <ul>
            ${items
              .map(
                (g) => `
              <li>
                <div class="item-head">
                  <strong>${escapeHtml(g.title)}</strong>
                  <span class="date">${escapeHtml(g.recordDate)}</span>
                </div>
                ${g.description ? `<p>${escapeHtml(g.description)}</p>` : ''}
              </li>`,
              )
              .join('')}
          </ul>
        </div>
      `
    })
    .filter(Boolean)
    .join('')

  const sessionsHtml = report.sessionHighlights
    .map(
      (s) => `
      <div class="session-row">
        <div class="item-head">
          <strong>${escapeHtml(s.title)}</strong>
          <span class="date">${escapeHtml(s.sessionDate)}</span>
        </div>
        <div class="meta">
          ${isZh ? `议题 ${s.discussedCount}/${s.agendaCount} · 行动项完成 ${s.completedActionCount} / 待办 ${s.openActionCount}` : `Topics ${s.discussedCount}/${s.agendaCount} · Actions ${s.completedActionCount} done / ${s.openActionCount} open`}
        </div>
        ${s.summary ? `<p>${escapeHtml(s.summary).replaceAll('\n', '<br/>')}</p>` : ''}
      </div>
    `,
    )
    .join('')

  const html = `<!doctype html>
<html lang="${isZh ? 'zh-CN' : 'en'}">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(isZh ? `一对一阶段成长复盘报告 - ${report.pair.memberName}` : `1-on-1 Growth Review Report - ${report.pair.memberName}`)}</title>
<style>
  @page { size: A4; margin: 16mm 15mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: "Helvetica Neue", Helvetica, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", Arial, sans-serif;
    color: #1F2329;
    background: #FFFFFF;
    font-size: 13px;
    line-height: 1.6;
  }
  .header {
    border-bottom: 2px solid #84C56A;
    padding-bottom: 12px;
    margin-bottom: 16px;
  }
  .header h1 { margin: 0 0 6px; font-size: 20px; font-weight: 700; }
  .header .sub { color: #646A73; font-size: 12px; }
  .notice {
    background: #F4F9F1;
    color: #347D1A;
    padding: 8px 12px;
    border-radius: 6px;
    font-size: 11.5px;
    margin-bottom: 16px;
  }
  .kpis {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 10px;
    margin-bottom: 20px;
  }
  .kpi {
    background: #F7F8FA;
    border-radius: 8px;
    padding: 10px 12px;
  }
  .kpi .lbl { color: #646A73; font-size: 11px; }
  .kpi .val { font-size: 18px; font-weight: 700; margin-top: 4px; color: #1F2329; }
  h2 {
    font-size: 15px;
    font-weight: 600;
    margin: 20px 0 10px;
    padding-bottom: 4px;
    border-bottom: 1px solid #E5E7EB;
  }
  h3 { font-size: 13px; font-weight: 600; margin: 12px 0 6px; color: #347D1A; }
  ul { margin: 0; padding-left: 18px; }
  li { margin-bottom: 8px; break-inside: avoid; }
  .item-head { display: flex; justify-content: space-between; gap: 12px; }
  .date { color: #8F959E; font-size: 11.5px; white-space: nowrap; }
  .meta { color: #646A73; font-size: 11.5px; margin-top: 2px; }
  p { margin: 4px 0 0; color: #4B5563; font-size: 12.5px; }
  .session-row { padding: 8px 0; border-bottom: 1px dashed #E5E7EB; break-inside: avoid; }
  .session-row:last-child { border-bottom: none; }
</style>
</head>
<body>
  <div class="header">
    <h1>${escapeHtml(isZh ? `一对一阶段成长复盘报告 · ${report.pair.memberName}` : `1-on-1 Growth Review Report · ${report.pair.memberName}`)}</h1>
    <div class="sub">
      ${isZh ? `统计周期：${escapeHtml(report.fromDate)} 至 ${escapeHtml(report.toDate)} · 谈话配对：${escapeHtml(report.pair.managerName)}（主管） / ${escapeHtml(report.pair.memberName)}（成员）` : `Period: ${escapeHtml(report.fromDate)} to ${escapeHtml(report.toDate)} · Pair: ${escapeHtml(report.pair.managerName)} (Manager) / ${escapeHtml(report.pair.memberName)} (Member)`}
    </div>
  </div>
  <div class="notice">
    ${escapeHtml(isZh ? '数据安全说明：本报告仅汇总双方共享议题、行动项、状态打卡与成长记录，已自动排除全部个人私密备忘。' : 'Privacy Notice: Compiled solely from shared agendas, action items, check-ins, and growth logs; all personal private notes are excluded.')}
  </div>
  <div class="kpis">
    <div class="kpi">
      <div class="lbl">${isZh ? '谈话总场次' : 'Total Sessions'}</div>
      <div class="val">${report.sessionCount}</div>
    </div>
    <div class="kpi">
      <div class="lbl">${isZh ? '已完成行动项' : 'Completed Actions'}</div>
      <div class="val">${report.completedActionCount}/${report.totalActionCount} (${report.completionRate}%)</div>
    </div>
    <div class="kpi">
      <div class="lbl">${isZh ? '周期情绪均分' : 'Avg Mood'}</div>
      <div class="val">${report.avgMoodScore !== null ? `${report.avgMoodScore} / 5` : '—'}</div>
    </div>
    <div class="kpi">
      <div class="lbl">${isZh ? '成长记录沉淀' : 'Growth Records'}</div>
      <div class="val">${report.growthRecords.length}</div>
    </div>
  </div>
  <h2>${isZh ? '分类成长里程碑与认可' : 'Growth Milestones & Recognitions'}</h2>
  ${growthSectionsHtml || `<p>${isZh ? '该周期内暂无成长记录' : 'No growth records in this period'}</p>`}
  <h2>${isZh ? '核心谈话摘要' : 'Core Session Highlights'}</h2>
  ${sessionsHtml || `<p>${isZh ? '该周期内暂无谈话场次' : 'No sessions in this period'}</p>`}
</body>
</html>`

  const iframe = document.createElement('iframe')
  iframe.style.position = 'fixed'
  iframe.style.right = '0'
  iframe.style.bottom = '0'
  iframe.style.width = '0'
  iframe.style.height = '0'
  iframe.style.border = '0'
  iframe.setAttribute('aria-hidden', 'true')
  document.body.appendChild(iframe)

  const doc = iframe.contentDocument || iframe.contentWindow?.document
  if (!doc) {
    document.body.removeChild(iframe)
    return
  }
  doc.open()
  doc.write(html)
  doc.close()

  window.setTimeout(() => {
    try {
      iframe.contentWindow?.focus()
      iframe.contentWindow?.print()
    } finally {
      window.setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe)
      }, 1000)
    }
  }, 150)
}
