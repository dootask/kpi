import { useEffect, useRef, useState } from 'react'
import { api, ApiError } from '#/lib/api'
import { alertError, toastSuccess } from '#/lib/dootask'
import { formatPeriod } from '#/lib/format'
import { useT } from '#/lib/i18n'
import type { Payslip } from '#/lib/types'
import { ResponsiveModal, useFrozenValue } from '#/components/responsive-modal'
import { SignaturePad } from '#/components/signature-pad'
import type { SignaturePadHandle } from '#/components/signature-pad'
import { Button } from '#/components/ui/button'
import { Textarea } from '#/components/ui/textarea'
import { Label } from '#/components/ui/label'

/**
 * 签收确认弹层：员工手写签名 + 可选反馈，提交后记录签收时间/反馈/签名。
 * 签名为必填（「手动签字确认」），反馈选填。
 */
export function AckModal({
  open,
  payslip,
  onOpenChange,
  onAcked,
}: {
  open: boolean
  payslip: Payslip | null
  onOpenChange: (open: boolean) => void
  onAcked: () => void
}) {
  const { t } = useT()
  const shown = useFrozenValue(payslip, open)
  const [feedback, setFeedback] = useState('')
  const [saving, setSaving] = useState(false)
  const padRef = useRef<SignaturePadHandle | null>(null)

  useEffect(() => {
    if (!open || !payslip) return
    setFeedback('')
    padRef.current?.clear()
  }, [open, payslip])

  async function submit() {
    if (!shown) return
    const signature = padRef.current?.toDataURL() ?? null
    if (!signature) {
      await alertError({ title: t('ack.modal.signFirst') })
      return
    }
    setSaving(true)
    try {
      await api(`/payslips/${shown.id}/ack`, {
        method: 'POST',
        json: { feedback: feedback.trim() || null, signature },
      })
      await toastSuccess(t('ack.modal.acked'))
      onOpenChange(false)
      onAcked()
    } catch (e) {
      await alertError({
        title: t('ack.modal.ackFailed'),
        content: e instanceof ApiError ? e.message : t('ack.retryLater'),
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={onOpenChange}
      title={t('ack.modal.title')}
      description={
        shown
          ? t('ack.modal.desc', { period: formatPeriod(shown.period) })
          : undefined
      }
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <Label>{t('ack.modal.signatureLabel')}</Label>
          <SignaturePad ref={padRef} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="ack-feedback">{t('ack.modal.feedbackLabel')}</Label>
          <Textarea
            id="ack-feedback"
            rows={3}
            placeholder={t('ack.modal.feedbackPlaceholder')}
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
          />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            {t('common.cancel')}
          </Button>
          <Button type="button" onClick={submit} disabled={saving}>
            {saving ? t('common.submitting') : t('ack.modal.confirm')}
          </Button>
        </div>
      </div>
    </ResponsiveModal>
  )
}
