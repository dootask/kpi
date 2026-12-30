import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, TriangleAlert } from 'lucide-react'
import { api, ApiError } from '#/lib/api'
import { alertError, toastSuccess } from '#/lib/dootask'
import { formatMoney, formatPeriod } from '#/lib/format'
import { useT } from '#/lib/i18n'
import type { Payslip } from '#/lib/types'
import { SideDrawer } from '#/components/responsive-modal'
import { Button } from '#/components/ui/button'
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

/**
 * 通知失败清单（B5）：列出「已发放但通知发送失败」的工资条；可逐条或一键重发。
 * 重发复用发放通知（幂等）：成功后该条从清单消失（notify_status 转 sent）。
 */
export function NotifyFailedModal({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useT()
  const [rows, setRows] = useState<Array<Payslip> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<number | 'all' | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      setRows(await api<Array<Payslip>>('/payslips/notify-failed'))
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('lists.loadFailed'))
      setRows([])
    }
  }, [t])

  useEffect(() => {
    if (!open) return
    void load()
  }, [open, load])

  async function renotifyOne(p: Payslip): Promise<boolean> {
    const res = await api<{ sent: boolean }>(`/payslips/${p.id}/renotify`, {
      method: 'POST',
    })
    return res.sent
  }

  async function handleRenotify(p: Payslip) {
    setBusyId(p.id)
    try {
      const sent = await renotifyOne(p)
      await toastSuccess(
        sent
          ? t('lists.notifyFailed.resent')
          : t('lists.notifyFailed.resendUndelivered'),
      )
      await load()
    } catch (e) {
      await alertError({
        title: t('lists.notifyFailed.resendFailed'),
        content: e instanceof ApiError ? e.message : t('lists.retryLater'),
      })
    } finally {
      setBusyId(null)
    }
  }

  async function handleRenotifyAll() {
    if (!rows || rows.length === 0) return
    setBusyId('all')
    let sent = 0
    const total = rows.length
    try {
      for (const p of rows) {
        try {
          if (await renotifyOne(p)) sent++
        } catch {
          /* 单条失败不打断整体重发 */
        }
      }
      await toastSuccess(t('lists.notifyFailed.resendAllDone', { total, sent }))
      await load()
    } finally {
      setBusyId(null)
    }
  }

  return (
    <SideDrawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('lists.notifyFailed.title')}
      description={t('lists.notifyFailed.desc')}
      className="sm:max-w-[680px]"
      footer={
        rows && rows.length > 0 ? (
          <div className="flex w-full items-center justify-between gap-2">
            <span className="text-sm text-muted-foreground">
              {t('lists.notifyFailed.count', { n: rows.length })}
            </span>
            <Button
              size="sm"
              onClick={handleRenotifyAll}
              disabled={busyId !== null}
            >
              <RefreshCw className="size-4" />
              {busyId === 'all'
                ? t('lists.notifyFailed.resendingAll')
                : t('lists.notifyFailed.resendAll')}
            </Button>
          </div>
        ) : undefined
      }
    >
      {rows === null ? (
        <Loading />
      ) : error ? (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : rows.length === 0 ? (
        <EmptyState
          title={t('lists.notifyFailed.empty')}
          hint={t('lists.notifyFailed.emptyHint')}
        />
      ) : (
        <Table>
          <TableHeader className="sticky top-0 z-10 bg-[var(--block)]">
                <TableRow>
                  <TableHead>{t('common.employee')}</TableHead>
                  <TableHead>{t('lists.month')}</TableHead>
                  <TableHead className="text-right">{t('common.net')}</TableHead>
                  <TableHead>{t('lists.notifyCol')}</TableHead>
                  <TableHead className="text-right">
                    {t('lists.action')}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium">
                      {p.employeeName || `用户#${p.userId}`}
                    </TableCell>
                    <TableCell>{formatPeriod(p.period)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatMoney(p.net)}
                    </TableCell>
                    <TableCell className="text-xs text-danger-text">
                      {t('lists.notifyStatus.failed')}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleRenotify(p)}
                        disabled={busyId !== null}
                      >
                        <RefreshCw className="size-4" />
                        {busyId === p.id
                          ? t('lists.notifyFailed.resending')
                          : t('lists.notifyFailed.resend')}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
      )}
    </SideDrawer>
  )
}
