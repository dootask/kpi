import { useCallback, useEffect, useState } from 'react'
import { CalendarClock, Send, TriangleAlert, X } from 'lucide-react'
import { api, ApiError } from '#/lib/api'
import { alertError, confirm, toastSuccess } from '#/lib/dootask'
import { formatDateTime, formatMoney, formatPeriod } from '#/lib/format'
import { useT } from '#/lib/i18n'
import type { Payslip } from '#/lib/types'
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

/**
 * 定时发放清单：列出待发放（scheduled）的工资条，按发放时间升序。
 * 管理员可「立即发放」（转 issued 并即时通知）或「取消」（回到草稿）。
 * 到期发放由服务端调度任务自动完成，无需此处操作。
 */
export function ScheduledModal({
  open,
  onOpenChange,
  onChanged,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onChanged: () => void
}) {
  const { t } = useT()
  const [rows, setRows] = useState<Array<Payslip> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<number | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      setRows(await api<Array<Payslip>>('/payslips/scheduled'))
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('lists.loadFailed'))
      setRows([])
    }
  }, [t])

  useEffect(() => {
    if (!open) return
    void load()
  }, [open, load])

  // 立即发放 / 取消都复用 PATCH 状态接口：issued 即时发放并通知，draft 即取消定时回草稿。
  async function patchStatus(p: Payslip, status: 'issued' | 'draft') {
    setBusyId(p.id)
    try {
      await api(`/payslips/${p.id}`, { method: 'PATCH', json: { status } })
      await toastSuccess(
        status === 'issued'
          ? t('lists.scheduled.issuedNow')
          : t('lists.scheduled.cancelled'),
      )
      await load()
      onChanged()
    } catch (e) {
      await alertError({
        title: t('lists.scheduled.actionFailed'),
        content: e instanceof ApiError ? e.message : t('lists.retryLater'),
      })
    } finally {
      setBusyId(null)
    }
  }

  async function handleCancel(p: Payslip) {
    const yes = await confirm({
      title: t('lists.scheduled.confirmTitle'),
      content: t('lists.scheduled.confirmContent', {
        employee: p.employeeName || `用户#${p.userId}`,
        period: formatPeriod(p.period),
      }),
      confirmText: t('index.cancelSchedule'),
      destructive: true,
    })
    if (yes) await patchStatus(p, 'draft')
  }

  return (
    <SideDrawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('lists.scheduled.title')}
      description={t('lists.scheduled.desc')}
      className="sm:max-w-[680px]"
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
          title={t('lists.scheduled.empty')}
          hint={t('lists.scheduled.emptyHint')}
        />
      ) : (
        <div className="space-y-3">
          <span className="text-sm text-muted-foreground">
            {t('lists.scheduled.count', { n: rows.length })}
          </span>
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-[var(--block)]">
                <TableRow>
                  <TableHead>{t('common.employee')}</TableHead>
                  <TableHead>{t('lists.month')}</TableHead>
                  <TableHead className="text-right">{t('common.net')}</TableHead>
                  <TableHead>{t('lists.scheduled.issueTime')}</TableHead>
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
                    <TableCell>
                      <Badge variant="secondary" className="gap-1 font-normal">
                        <CalendarClock className="size-3" />
                        {formatDateTime(p.scheduledAt)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => patchStatus(p, 'issued')}
                          disabled={busyId !== null}
                        >
                          <Send className="size-4" />
                          {busyId === p.id
                            ? t('common.processing')
                            : t('lists.scheduled.issueNow')}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleCancel(p)}
                          disabled={busyId !== null}
                        >
                          <X className="size-4" /> {t('common.cancel')}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
        </div>
      )}
    </SideDrawer>
  )
}
