import { useCallback, useEffect, useState } from 'react'
import { BellRing, TriangleAlert } from 'lucide-react'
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
 * 未查看清单：列出「已发放但员工尚未查看」的工资条；可逐条或一键催办（再发提醒私信）。
 */
export function UnviewedModal({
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
      setRows(await api<Array<Payslip>>('/payslips/unviewed'))
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('lists.loadFailed'))
      setRows([])
    }
  }, [t])

  useEffect(() => {
    if (!open) return
    void load()
  }, [open, load])

  async function remindOne(p: Payslip): Promise<boolean> {
    const res = await api<{ sent: boolean }>(`/payslips/${p.id}/remind`, {
      method: 'POST',
    })
    return res.sent
  }

  async function handleRemind(p: Payslip) {
    setBusyId(p.id)
    try {
      const sent = await remindOne(p)
      await toastSuccess(
        sent
          ? t('lists.unviewed.remindSent')
          : t('lists.unviewed.remindUndelivered'),
      )
    } catch (e) {
      await alertError({
        title: t('lists.unviewed.remindFailed'),
        content: e instanceof ApiError ? e.message : t('lists.retryLater'),
      })
    } finally {
      setBusyId(null)
    }
  }

  async function handleRemindAll() {
    if (!rows || rows.length === 0) return
    setBusyId('all')
    let sent = 0
    try {
      for (const p of rows) {
        try {
          if (await remindOne(p)) sent++
        } catch {
          /* 单条失败不打断整体催办 */
        }
      }
      await toastSuccess(
        t('lists.unviewed.remindAllDone', { total: rows.length, sent }),
      )
    } finally {
      setBusyId(null)
    }
  }

  return (
    <SideDrawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('lists.unviewed.title')}
      description={t('lists.unviewed.desc')}
      className="sm:max-w-[680px]"
      footer={
        rows && rows.length > 0 ? (
          <div className="flex w-full items-center justify-between gap-2">
            <span className="text-sm text-muted-foreground">
              {t('lists.unviewed.count', { n: rows.length })}
            </span>
            <Button
              size="sm"
              onClick={handleRemindAll}
              disabled={busyId !== null}
            >
              <BellRing className="size-4" />
              {busyId === 'all'
                ? t('lists.unviewed.remindingAll')
                : t('lists.unviewed.remindAll')}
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
          title={t('lists.unviewed.empty')}
          hint={t('lists.unviewed.emptyHint')}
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
                    <TableCell className="text-xs text-muted-foreground">
                      {p.notifyStatus === 'sent'
                        ? t('lists.notifyStatus.sent')
                        : p.notifyStatus === 'failed'
                          ? t('lists.notifyStatus.failed')
                          : t('lists.notifyStatus.none')}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleRemind(p)}
                        disabled={busyId !== null}
                      >
                        <BellRing className="size-4" />
                        {busyId === p.id
                          ? t('lists.unviewed.sending')
                          : t('lists.unviewed.remind')}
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
