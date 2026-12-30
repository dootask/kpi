import { useEffect, useMemo, useState } from 'react'
import { BadgeCheck, FileText, Info } from 'lucide-react'
import { api } from '#/lib/api'
import { alertError, toastSuccess } from '#/lib/dootask'
import { formatMoney, formatPeriod } from '#/lib/format'
import { useT } from '#/lib/i18n'
import type { Payslip } from '#/lib/types'
import type { CostConfig } from '#/lib/cost'
import { issuedOnly } from '#/lib/stats'
import { exportCertPdf } from '#/lib/exporters'
import { SideDrawer } from '#/components/responsive-modal'
import { Button } from '#/components/ui/button'
import { Label } from '#/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select'
import { Alert, AlertDescription } from '#/components/ui/alert'

const MAX_MONTHS = 12

/**
 * 员工薪资证明（PDF，含抬头 / 盖章位占位）。
 *  - 员工：为本人开具（rows 本就只含本人已发放工资条）。
 *  - 管理员：可选择任一已发放员工开具。
 * 取该员工最近 ≤12 个月 issued 记录，按月平均应发/实发生成证明。
 */
export function SalaryCertModal({
  open,
  onOpenChange,
  rows,
  isAdmin,
  selfName,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  rows: Array<Payslip>
  isAdmin: boolean
  selfName: string
}) {
  const { t } = useT()
  const [company, setCompany] = useState<string | null>(null)
  const [selectedUser, setSelectedUser] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)

  // issued 工资条按员工分组（管理员选人用）。
  const employees = useMemo(() => {
    const map = new Map<number, { name: string; list: Array<Payslip> }>()
    for (const p of issuedOnly(rows)) {
      const e = map.get(p.userId) ?? {
        name: p.employeeName || `用户#${p.userId}`,
        list: [],
      }
      e.list.push(p)
      map.set(p.userId, e)
    }
    // 每人按月份降序，取最近 MAX_MONTHS。
    for (const e of map.values())
      e.list = e.list
        .sort((a, b) => (a.period < b.period ? 1 : -1))
        .slice(0, MAX_MONTHS)
    return map
  }, [rows])

  useEffect(() => {
    if (!open) return
    api<CostConfig>('/settings/cost')
      .then((c) => setCompany(c.companyName))
      .catch(() => setCompany(null))
    if (isAdmin) {
      const first = employees.keys().next().value
      setSelectedUser(first ?? null)
    }
  }, [open, isAdmin, employees])

  // 目标员工的记录与姓名。
  const target = isAdmin
    ? selectedUser != null
      ? employees.get(selectedUser)
      : undefined
    : {
        name: selfName,
        list: issuedOnly(rows)
          .sort((a, b) => (a.period < b.period ? 1 : -1))
          .slice(0, MAX_MONTHS),
      }

  const list = target?.list ?? []
  const months = list.length
  const avgNet = months
    ? Math.round(list.reduce((s, p) => s + p.net, 0) / months)
    : 0

  async function generate() {
    if (!target || months === 0) {
      await alertError({
        title: t('ack.cert.noRecordsTitle'),
        content: t('ack.cert.noRecordsContent'),
      })
      return
    }
    setBusy(true)
    try {
      await exportCertPdf({
        companyName: company,
        employeeName: target.name,
        payslips: list,
      })
      await toastSuccess(t('ack.cert.generated'))
      onOpenChange(false)
    } catch (e) {
      await alertError({
        title: t('ack.cert.generateFailed'),
        content: e instanceof Error ? e.message : t('ack.retryLater'),
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <SideDrawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('ack.cert.title')}
      description={t('ack.cert.desc')}
      className="sm:max-w-[520px]"
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={busy}
          >
            {t('common.cancel')}
          </Button>
          <Button type="button" onClick={generate} disabled={busy || months === 0}>
            <FileText className="size-4" />
            {busy ? t('ack.cert.generating') : t('ack.cert.generate')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {isAdmin && (
          <div className="space-y-2">
            <Label htmlFor="cert-emp">{t('ack.cert.selectEmployee')}</Label>
            <Select
              value={selectedUser != null ? String(selectedUser) : undefined}
              onValueChange={(v) => setSelectedUser(Number(v))}
            >
              <SelectTrigger id="cert-emp" className="w-full">
                <SelectValue placeholder={t('ack.cert.selectEmployee')} />
              </SelectTrigger>
              <SelectContent>
                {[...employees.entries()].map(([uid, e]) => (
                  <SelectItem key={uid} value={String(uid)}>
                    {e.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <Alert>
          <Info />
          <AlertDescription>
            {months === 0 ? (
              <span className="text-muted-foreground">{t('ack.cert.noIssued')}</span>
            ) : (
              <div className="space-y-1">
                <div>
                  {t('ack.cert.employeeLabel')}
                  <b>{target?.name}</b>
                </div>
                <div className="text-muted-foreground">
                  {t('ack.cert.recentMonths', {
                    months,
                    from: formatPeriod(list[list.length - 1].period),
                    to: formatPeriod(list[0].period),
                  })}
                </div>
                <div>
                  {t('ack.cert.avgNet')}
                  <b className="tabular-nums">{formatMoney(avgNet)}</b>
                </div>
              </div>
            )}
          </AlertDescription>
        </Alert>

        {!company && (
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <BadgeCheck className="size-3" />
            {t('ack.cert.noLetterhead')}
          </p>
        )}
      </div>
    </SideDrawer>
  )
}
