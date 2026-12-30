import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, MessageCircleWarning, TriangleAlert } from 'lucide-react'
import { api, ApiError } from '#/lib/api'
import { alertError, toastSuccess } from '#/lib/dootask'
import { formatDateTime, formatPeriod } from '#/lib/format'
import type { Payslip, PayslipDispute } from '#/lib/types'
import { ResponsiveModal, useFrozenValue } from '#/components/responsive-modal'
import { Button } from '#/components/ui/button'
import { Badge } from '#/components/ui/badge'
import { Textarea } from '#/components/ui/textarea'
import { Loading } from '#/components/ui/misc'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { useT } from '#/lib/i18n'

/**
 * 员工异议弹层（B4）：员工对自己「已发放」的工资条提出疑问（个税/社保算错等），独立于一次性签收，可多次提交。
 * 能看到自己历次异议及管理员回复 / 解决状态。
 */
export function DisputeModal({
  open,
  payslip,
  onOpenChange,
}: {
  open: boolean
  payslip: Payslip | null
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useT()
  const shown = useFrozenValue(payslip, open)
  const [list, setList] = useState<Array<PayslipDispute> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)

  const load = useCallback(
    async (id: number) => {
      setError(null)
      try {
        setList(await api<Array<PayslipDispute>>(`/payslips/${id}/disputes`))
      } catch (e) {
        setError(e instanceof ApiError ? e.message : t('dispute.loadFailed'))
        setList([])
      }
    },
    [t],
  )

  useEffect(() => {
    if (!open || !payslip) return
    setMessage('')
    setList(null)
    void load(payslip.id)
  }, [open, payslip, load])

  async function submit() {
    if (!shown) return
    const text = message.trim()
    if (!text) {
      await alertError({ title: t('dispute.modal.needMessage') })
      return
    }
    setSaving(true)
    try {
      await api(`/payslips/${shown.id}/disputes`, {
        method: 'POST',
        json: { message: text },
      })
      await toastSuccess(t('dispute.modal.submitted'))
      setMessage('')
      await load(shown.id)
    } catch (e) {
      await alertError({
        title: t('dispute.modal.submitFailed'),
        content: e instanceof ApiError ? e.message : t('dispute.tryAgainLater'),
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={onOpenChange}
      title={t('dispute.modal.title')}
      description={
        shown
          ? t('dispute.modal.description', {
              period: formatPeriod(shown.period),
            })
          : undefined
      }
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <Textarea
            rows={3}
            placeholder={t('dispute.modal.placeholder')}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
          <div className="flex justify-end">
            <Button type="button" onClick={submit} disabled={saving}>
              <MessageCircleWarning className="size-4" />
              {saving ? t('common.submitting') : t('dispute.modal.submit')}
            </Button>
          </div>
        </div>

        <div className="border-t pt-3">
          <p className="mb-2 text-sm font-medium">
            {t('dispute.modal.historyTitle')}
          </p>
          {list === null ? (
            <Loading />
          ) : error ? (
            <Alert variant="destructive">
              <TriangleAlert />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : list.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t('dispute.modal.empty')}
            </p>
          ) : (
            <ul className="max-h-[40vh] space-y-2.5 overflow-auto">
              {list.map((d) => (
                <li
                  key={d.id}
                  className="rounded-2xl bg-[var(--fill-subtle)] p-3.5 text-sm"
                >
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="text-xs text-text-3 tabular-nums">
                      {formatDateTime(d.createdAt)}
                    </span>
                    {d.status === 'resolved' ? (
                      <Badge variant="success" className="gap-1">
                        <CheckCircle2 className="size-3" />{' '}
                        {t('dispute.status.resolved')}
                      </Badge>
                    ) : (
                      <Badge variant="outline">{t('dispute.status.open')}</Badge>
                    )}
                  </div>
                  <p className="whitespace-pre-wrap">{d.message}</p>
                  {d.adminReply && (
                    <div className="mt-2 rounded-xl bg-[var(--fill)] p-2.5 text-text-2">
                      <span className="font-medium text-foreground">
                        {t('dispute.modal.adminReplyLabel')}
                      </span>
                      <span className="whitespace-pre-wrap">{d.adminReply}</span>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </ResponsiveModal>
  )
}
