import { useCallback, useEffect, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { api, ApiError } from '#/lib/api'
import { formatDateTime, formatMoney, formatPeriod } from '#/lib/format'
import { t, useT } from '#/lib/i18n'
import type { AuditLogEntry, AuditLogPage } from '#/lib/types'
import { SideDrawer } from '#/components/responsive-modal'
import { Button } from '#/components/ui/button'
import { Badge } from '#/components/ui/badge'
import { EmptyState, Loading } from '#/components/ui/misc'
import { Alert, AlertDescription } from '#/components/ui/alert'

const PAGE_SIZE = 20

// 审计动作展示名走字典 'audit.action.<action>'；未知动作回退原始 action 串（内部标识不译）。
function actionLabel(action: string): string {
  const key = `audit.action.${action}`
  const label = t(key)
  return label === key ? action : label
}

// 目标类型展示名走字典 'audit.target.<type>'；未知类型回退原始 type 串。
function targetLabel(type: string): string {
  const key = `audit.target.${type}`
  const label = t(key)
  return label === key ? type : label
}

// 高危动作标红，便于审计时一眼看到撤回/删除/超阈值放行。
const DESTRUCTIVE = new Set([
  'payslip.delete',
  'payslip.revoke',
  'batch.revoke',
  'batch.delete',
  'cost.override',
  'cost.block',
  'backup.restore',
  'backup.delete',
])

/** 从 detail JSON 提炼一行可读摘要（取关键字段，缺失则不显示）。 */
function summarizeDetail(raw: string | null): string {
  if (!raw) return ''
  let d: Record<string, unknown>
  try {
    d = JSON.parse(raw)
  } catch {
    return ''
  }
  if (!d || typeof d !== 'object') return ''
  const parts: Array<string> = []
  if (typeof d.period === 'string') parts.push(formatPeriod(d.period))
  if (typeof d.net === 'number')
    parts.push(t('audit.detail.net', { amount: formatMoney(d.net) }))
  if (typeof d.fromStatus === 'string' && typeof d.toStatus === 'string')
    parts.push(`${d.fromStatus} → ${d.toStatus}`)
  if (typeof d.name === 'string') parts.push(String(d.name))
  if (typeof d.via === 'string')
    parts.push(
      d.via === 'scheduled'
        ? t('audit.detail.via.scheduled')
        : d.via === 'manual'
          ? t('audit.detail.via.manual')
          : String(d.via),
    )
  if (typeof d.size === 'number' && d.size > 0)
    parts.push(
      d.size < 1048576
        ? `${(d.size / 1024).toFixed(0)} KB`
        : `${(d.size / 1048576).toFixed(1)} MB`,
    )
  if (typeof d.committed === 'number')
    parts.push(
      d.failed
        ? t('audit.detail.committedWithFailed', {
            n: d.committed,
            failed: Number(d.failed),
          })
        : t('audit.detail.committed', { n: d.committed }),
    )
  if (typeof d.reason === 'string') parts.push(String(d.reason))
  return parts.join(' · ')
}

/**
 * 审计日志查看器（A4 管理界面入口）：管理员可见的工资条管理操作留痕，倒序分页。
 * 后端 GET /api/audit 已附操作人昵称；高危动作标红。
 */
export function AuditLogModal({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useT()
  const [page, setPage] = useState<AuditLogPage | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [offset, setOffset] = useState(0)

  const load = useCallback(async (off: number) => {
    setError(null)
    try {
      setPage(
        await api<AuditLogPage>(`/audit?limit=${PAGE_SIZE}&offset=${off}`),
      )
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('audit.loadFailed'))
      setPage(null)
    }
  }, [t])

  // 打开时回到首页并加载；关闭时不保留分页状态。
  useEffect(() => {
    if (!open) return
    setOffset(0)
    void load(0)
  }, [open, load])

  const total = page?.total ?? 0
  const from = total === 0 ? 0 : offset + 1
  const to = Math.min(offset + PAGE_SIZE, total)

  function go(nextOffset: number) {
    setOffset(nextOffset)
    void load(nextOffset)
  }

  return (
    <SideDrawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('audit.title')}
      description={t('audit.description')}
      className="sm:max-w-[660px]"
      footer={
        page && page.items.length > 0 ? (
          <div className="flex w-full items-center justify-between gap-2 text-sm text-muted-foreground">
            <span className="tabular-nums">
              {t('audit.range', { from, to, total })}
            </span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={offset <= 0}
                onClick={() => go(Math.max(offset - PAGE_SIZE, 0))}
              >
                {t('audit.prev')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={to >= total}
                onClick={() => go(offset + PAGE_SIZE)}
              >
                {t('audit.next')}
              </Button>
            </div>
          </div>
        ) : undefined
      }
    >
      <div className="space-y-3">
        {page === null && !error ? (
          <Loading />
        ) : error ? (
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : !page || page.items.length === 0 ? (
          <EmptyState title={t('audit.empty')} hint={t('audit.emptyHint')} />
        ) : (
          <ul className="space-y-2">
            {page.items.map((e) => (
              <AuditRow key={e.id} entry={e} />
            ))}
          </ul>
        )}
      </div>
    </SideDrawer>
  )
}

function AuditRow({ entry }: { entry: AuditLogEntry }) {
  const label = actionLabel(entry.action)
  const summary = summarizeDetail(entry.detail)
  const target =
    entry.targetType && entry.targetId
      ? `${targetLabel(entry.targetType)} #${entry.targetId}`
      : ''
  return (
    <li className="rounded-2xl bg-[var(--fill-subtle)] p-3.5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex flex-wrap items-center gap-2">
          <Badge
            variant={DESTRUCTIVE.has(entry.action) ? 'danger' : 'secondary'}
          >
            {label}
          </Badge>
          <span className="font-medium">{entry.actorName || `用户#${entry.actorUserId}`}</span>
          {target && <span className="text-xs text-text-3">{target}</span>}
        </span>
        <span className="text-xs text-text-3 tabular-nums">
          {formatDateTime(entry.createdAt)}
        </span>
      </div>
      {summary && (
        <p className="mt-1.5 whitespace-pre-wrap text-xs text-text-2">{summary}</p>
      )}
    </li>
  )
}
