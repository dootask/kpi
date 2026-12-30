import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, RotateCcw, Trash2, TriangleAlert, Undo2 } from 'lucide-react'
import { api, ApiError } from '#/lib/api'
import { t, useT } from '#/lib/i18n'
import { alertError, confirm, toastSuccess } from '#/lib/dootask'
import { formatMoney, formatPeriod } from '#/lib/format'
import type { Payslip, PayslipBatch, PayslipStatus } from '#/lib/types'
import { SideDrawer } from '#/components/responsive-modal'
import { Button } from '#/components/ui/button'
import { Badge } from '#/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { EmptyState, Loading } from '#/components/ui/misc'
import { Alert, AlertDescription } from '#/components/ui/alert'

const STATUS_VARIANT: Record<
  PayslipStatus,
  'success' | 'muted' | 'outline' | 'secondary'
> = {
  draft: 'outline',
  scheduled: 'secondary',
  issued: 'success',
  revoked: 'muted',
}

// 状态徽章文案：渲染期按当前语言取词（不能停在模块加载期固定语言）。
function statusLabel(s: PayslipStatus): string {
  return t(`status.${s}`)
}

// 批次视图：列出历次批量发放（按月），点开看某批次各行工资条的当前状态。
// onChanged：批次内发生整批撤回/转草稿/删除后，通知首页重新拉取工资条列表。
export function BatchListModal({
  open,
  onOpenChange,
  onChanged,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onChanged?: () => void
}) {
  const { t } = useT()
  const [list, setList] = useState<Array<PayslipBatch> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<PayslipBatch | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      setList(await api<Array<PayslipBatch>>('/payslips/batch'))
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('batch.loadFailed'))
      setList([])
    }
  }, [])

  useEffect(() => {
    if (!open) return
    setSelected(null)
    void load()
  }, [open, load])

  return (
    <SideDrawer
      open={open}
      onOpenChange={onOpenChange}
      title={
        selected
          ? t('batch.list.batchTitle', { period: formatPeriod(selected.period) })
          : t('batch.list.title')
      }
      description={
        selected ? t('batch.detail.desc') : t('batch.list.desc')
      }
      className="sm:max-w-[720px]"
      footer={
        selected ? (
          <div className="flex w-full items-center justify-start">
            <Button
              type="button"
              variant="outline"
              onClick={() => setSelected(null)}
            >
              <ArrowLeft className="size-4" /> {t('common.back')}
            </Button>
          </div>
        ) : undefined
      }
    >
      {selected ? (
        <BatchDetail
          batch={selected}
          onActed={() => {
            void load()
            onChanged?.()
          }}
          onDeleted={() => {
            setSelected(null)
            void load()
            onChanged?.()
          }}
        />
      ) : list === null ? (
        <Loading />
      ) : error ? (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : list.length === 0 ? (
        <EmptyState
          title={t('batch.list.empty.title')}
          hint={t('batch.list.empty.hint')}
        />
      ) : (
        <Table>
          <TableHeader className="sticky top-0 z-10 bg-[var(--block)]">
              <TableRow>
                <TableHead>{t('common.period')}</TableHead>
                <TableHead>{t('batch.list.col.intent')}</TableHead>
                <TableHead className="text-right">{t('batch.list.col.rows')}</TableHead>
                <TableHead>{t('batch.list.col.distribution')}</TableHead>
                <TableHead>{t('batch.list.col.time')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((b) => (
                <TableRow
                  key={b.id}
                  className="cursor-pointer"
                  onClick={() => setSelected(b)}
                >
                  <TableCell className="font-medium">
                    {formatPeriod(b.period)}
                  </TableCell>
                  <TableCell>
                    <Badge variant={STATUS_VARIANT[b.intentStatus]}>
                      {b.intentStatus === 'issued'
                        ? t('batch.intent.issued')
                        : b.intentStatus === 'scheduled'
                          ? t('batch.intent.scheduled')
                          : t('batch.intent.draft')}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {b.total}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {b.counts.issued > 0 &&
                      `${t('batch.dist.issued', { n: b.counts.issued })} `}
                    {b.counts.scheduled > 0 &&
                      `${t('batch.dist.scheduled', { n: b.counts.scheduled })} `}
                    {b.counts.draft > 0 &&
                      `${t('batch.dist.draft', { n: b.counts.draft })} `}
                    {b.counts.revoked > 0 &&
                      t('batch.dist.revoked', { n: b.counts.revoked })}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {b.createdAt}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
      )}
    </SideDrawer>
  )
}

function BatchDetail({
  batch,
  onActed,
  onDeleted,
}: {
  batch: PayslipBatch
  onActed: () => void
  onDeleted: () => void
}) {
  const { t } = useT()
  const [rows, setRows] = useState<Array<Payslip> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setError(null)
    try {
      const res = await api<{ batch: PayslipBatch; rows: Array<Payslip> }>(
        `/payslips/batch/${batch.id}`,
      )
      setRows(res.rows)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('batch.loadFailed'))
      setRows([])
    }
  }, [batch.id])

  useEffect(() => {
    void load()
  }, [load])

  // 整批撤回 / 转草稿只影响仍生效的 issued/scheduled 行；删除仅在「仅含草稿」时可用。
  const active = rows
    ? rows.filter((r) => r.status === 'issued' || r.status === 'scheduled')
    : []
  const ackedActive = active.filter((r) => r.acknowledgedAt).length
  const onlyDrafts =
    !!rows && rows.length > 0 && rows.every((r) => r.status === 'draft')

  function distText(): string {
    const c = { issued: 0, scheduled: 0 }
    for (const r of active) {
      if (r.status === 'issued') c.issued++
      else if (r.status === 'scheduled') c.scheduled++
    }
    const parts: Array<string> = []
    if (c.issued) parts.push(t('batch.dist.issuedLong', { n: c.issued }))
    if (c.scheduled) parts.push(t('batch.dist.scheduledLong', { n: c.scheduled }))
    return parts.join(' / ')
  }

  async function bulk(action: 'revoke' | 'draft') {
    const verb =
      action === 'revoke'
        ? t('batch.bulk.verb.revoke')
        : t('batch.bulk.verb.toDraft')
    const ackNote =
      action === 'revoke' && ackedActive > 0
        ? t('batch.bulk.ackNote', { n: ackedActive })
        : ''
    const yes = await confirm({
      title: t('batch.bulk.confirmTitle', { verb }),
      content: t('batch.bulk.confirmContent', {
        verb,
        n: active.length,
        dist: distText(),
        ackNote,
      }),
      confirmText:
        action === 'revoke' ? t('batch.bulk.revoke') : t('batch.bulk.toDraft'),
      destructive: true,
    })
    if (!yes) return
    setBusy(true)
    try {
      const res = await api<{ count: number }>(
        `/payslips/batch/${batch.id}`,
        { method: 'POST', json: { action } },
      )
      await toastSuccess(t('batch.bulk.done', { verb, n: res.count }))
      await load()
      onActed()
    } catch (e) {
      await alertError({
        title: t('batch.bulk.failTitle'),
        content: e instanceof ApiError ? e.message : t('common.networkError'),
      })
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    const yes = await confirm({
      title: t('batch.delete.confirmTitle'),
      content: t('batch.delete.confirmContent', { n: rows?.length ?? 0 }),
      confirmText: t('batch.bulk.delete'),
      destructive: true,
    })
    if (!yes) return
    setBusy(true)
    try {
      await api(`/payslips/batch/${batch.id}`, { method: 'DELETE' })
      await toastSuccess(t('batch.delete.done'))
      onDeleted()
    } catch (e) {
      await alertError({
        title: t('batch.delete.failTitle'),
        content: e instanceof ApiError ? e.message : t('common.networkError'),
      })
    } finally {
      setBusy(false)
    }
  }

  if (rows === null) return <Loading />
  if (error)
    return (
      <Alert variant="destructive">
        <TriangleAlert />
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    )
  if (rows.length === 0)
    return (
      <EmptyState
        title={t('batch.detail.empty.title')}
        hint={t('batch.detail.empty.hint')}
      />
    )

  return (
    <div className="space-y-3">
      {/* 整批操作工具条：撤回 / 转草稿（针对生效行）；仅含草稿时可删除整批。 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-muted-foreground">
          {active.length > 0
            ? t('batch.detail.activeCount', {
                n: active.length,
                dist: distText(),
              })
            : t('batch.detail.noActive')}
        </span>
        <div className="flex flex-wrap gap-2">
          {active.length > 0 && (
            <>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => bulk('revoke')}
              >
                <Undo2 className="size-4" /> {t('batch.bulk.revoke')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => bulk('draft')}
              >
                <RotateCcw className="size-4" /> {t('batch.bulk.toDraft')}
              </Button>
            </>
          )}
          {onlyDrafts && (
            <Button
              size="sm"
              variant="outline"
              className="text-destructive"
              disabled={busy}
              onClick={remove}
            >
              <Trash2 className="size-4" /> {t('batch.bulk.delete')}
            </Button>
          )}
        </div>
      </div>
      <BatchDetailTable rows={rows} />
    </div>
  )
}

function BatchDetailTable({ rows }: { rows: Array<Payslip> }) {
  const { t } = useT()
  return (
    <Table>
      <TableHeader className="sticky top-0 z-10 bg-[var(--block)]">
          <TableRow>
            <TableHead>{t('common.employee')}</TableHead>
            <TableHead>{t('common.period')}</TableHead>
            <TableHead className="text-right">{t('common.net')}</TableHead>
            <TableHead>{t('batch.list.col.status')}</TableHead>
            <TableHead>{t('batch.detail.col.ack')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((p) => {
            return (
              <TableRow key={p.id}>
                <TableCell className="font-medium">
                  {p.employeeName || `用户#${p.userId}`}
                </TableCell>
                <TableCell>{formatPeriod(p.period)}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatMoney(p.net)}
                </TableCell>
                <TableCell>
                  <Badge variant={STATUS_VARIANT[p.status]}>
                    {statusLabel(p.status)}
                  </Badge>
                </TableCell>
                <TableCell>
                  {p.status !== 'issued' ? (
                    <span className="text-xs text-muted-foreground">
                      {t('common.dash')}
                    </span>
                  ) : p.acknowledgedAt ? (
                    <div className="space-y-0.5">
                      <Badge variant="success">{t('batch.ack.acked')}</Badge>
                      {p.feedback && (
                        <div className="max-w-40 truncate text-xs text-muted-foreground">
                          {p.feedback}
                        </div>
                      )}
                    </div>
                  ) : (
                    <Badge variant="outline">{t('batch.ack.unacked')}</Badge>
                  )}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
  )
}
