import { useEffect, useRef, useState } from 'react'
import { Eraser, PenTool, KeyRound, XCircle } from 'lucide-react'
import { Modal } from '@/components/Modal'
import { signoffTask } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import type { OrderDetail } from '@/lib/types'

interface SignaturePadModalProps {
  open: boolean
  onClose: () => void
  taskId: string
  orderNo: string
  defaultSignerName: string
  defaultSignerContact: string
  onSigned: (detail: OrderDetail) => void
}

export default function SignaturePadModal({
  open,
  onClose,
  taskId,
  orderNo,
  defaultSignerName,
  defaultSignerContact,
  onSigned,
}: SignaturePadModalProps) {
  const { locale } = useT()
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const drawingRef = useRef(false)
  const [hasStroke, setHasStroke] = useState(false)
  const [decision, setDecision] = useState<'signed' | 'rejected'>('signed')
  const [method, setMethod] = useState<'signature_pad' | 'otp'>('signature_pad')
  const [signerName, setSignerName] = useState(defaultSignerName)
  const [signerRole, setSignerRole] = useState('')
  const [signerContact, setSignerContact] = useState(defaultSignerContact)
  const [otpCode, setOtpCode] = useState('')
  const [rejectReason, setRejectReason] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (open) {
      setSignerName(defaultSignerName)
      setSignerContact(defaultSignerContact)
      setDecision('signed')
      setMethod('signature_pad')
      setOtpCode('')
      setRejectReason('')
      setHasStroke(false)
    }
  }, [open, defaultSignerName, defaultSignerContact])

  function getPoint(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current
    if (!canvas) return { x: 0, y: 0 }
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    }
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    canvas.setPointerCapture(e.pointerId)
    drawingRef.current = true
    const pt = getPoint(e)
    ctx.strokeStyle = '#1f2329'
    ctx.lineWidth = 2.6
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(pt.x, pt.y)
    setHasStroke(true)
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return
    const ctx = canvasRef.current?.getContext('2d')
    if (!ctx) return
    const pt = getPoint(e)
    ctx.lineTo(pt.x, pt.y)
    ctx.stroke()
  }

  function handlePointerUp() {
    drawingRef.current = false
  }

  function clearCanvas() {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
    }
    setHasStroke(false)
  }

  async function handleSubmit() {
    if (!signerName.trim()) {
      await showToast('warning', locale === 'zh' ? '请填写客户签字人姓名' : 'Signer name is required')
      return
    }
    if (decision === 'rejected') {
      if (!rejectReason.trim()) {
        await showToast('warning', locale === 'zh' ? '拒签必须填写原因' : 'Rejection reason is required')
        return
      }
      const ok = await confirmAction({
        title: locale === 'zh' ? '确认客户拒签并生成返工单？' : 'Confirm Customer Rejection?',
        content:
          locale === 'zh'
            ? '提交拒签后，当前任务将标记为「需返工」，并自动生成关联返工任务草稿供重新派工。'
            : 'Submitting rejection will mark this task as Revisit Required and spawn a follow-up revisit task.',
        okType: 'danger',
      })
      if (!ok) return
    } else if (method === 'signature_pad' && !hasStroke) {
      await showToast('warning', locale === 'zh' ? '请在签名板上完成手写签名' : 'Please draw a signature first')
      return
    } else if (method === 'otp' && otpCode.trim().length < 4) {
      await showToast('warning', locale === 'zh' ? '请输入至少 4 位一次性验证码' : 'Enter 4+ digit OTP code')
      return
    }

    setSubmitting(true)
    try {
      const signatureData =
        decision === 'signed' && method === 'signature_pad' && canvasRef.current
          ? canvasRef.current.toDataURL('image/png')
          : ''
      const detail = await signoffTask(taskId, {
        decision,
        signerName: signerName.trim(),
        signerRole: signerRole.trim(),
        signerContact: signerContact.trim(),
        method,
        signatureData,
        otpCode: otpCode.trim(),
        rejectReason: rejectReason.trim(),
      })
      onSigned(detail)
      onClose()
      await showToast(
        'success',
        decision === 'rejected'
          ? locale === 'zh'
            ? '已记录客户拒签并自动创建返工任务'
            : 'Rejection logged and revisit task created'
          : locale === 'zh'
            ? '客户已确认签字，绑定当前报告快照'
            : 'Customer sign-off recorded',
      )
    } catch (e) {
      await showToast('error', String(e))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={locale === 'zh' ? `客户现场签字确认 · ${orderNo}` : `Customer Sign-Off · ${orderNo}`}
      subtitle={
        locale === 'zh'
          ? '签字绑定当前报告版本与签字主体快照；拒签将自动生成返工任务'
          : 'Bound to report version & signer snapshot; rejection spawns a revisit task'
      }
      footer={
        <>
          <button type="button" onClick={onClose} className="fs-btn-secondary">
            {locale === 'zh' ? '取消' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleSubmit}
            className={decision === 'rejected' ? 'fs-btn-danger' : 'fs-btn-primary'}
          >
            {submitting
              ? locale === 'zh'
                ? '提交中…'
                : 'Submitting…'
              : decision === 'rejected'
                ? locale === 'zh'
                  ? '提交拒签并生成返工'
                  : 'Submit Rejection & Revisit'
                : locale === 'zh'
                  ? '确认签字'
                  : 'Confirm Sign-Off'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          <button
            type="button"
            onClick={() => setDecision('signed')}
            className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium ${
              decision === 'signed'
                ? 'bg-[var(--segment)] text-[var(--primary-text)]'
                : 'text-[var(--text-2)]'
            }`}
            style={decision === 'signed' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            <PenTool className="h-3.5 w-3.5" />
            {locale === 'zh' ? '同意并签字' : 'Approve & Sign'}
          </button>
          <button
            type="button"
            onClick={() => setDecision('rejected')}
            className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium ${
              decision === 'rejected'
                ? 'bg-[var(--segment)] text-[var(--danger-text)]'
                : 'text-[var(--text-2)]'
            }`}
            style={decision === 'rejected' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            <XCircle className="h-3.5 w-3.5" />
            {locale === 'zh' ? '客户拒签（返工）' : 'Reject (Revisit)'}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '客户签字人姓名 *' : 'Signer Name *'}
            </label>
            <input
              value={signerName}
              onChange={(e) => setSignerName(e.target.value)}
              placeholder={locale === 'zh' ? '例如：李娜' : 'e.g. Li Na'}
              className="fs-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '职务 / 联系方式' : 'Role / Contact'}
            </label>
            <input
              value={signerRole}
              onChange={(e) => setSignerRole(e.target.value)}
              placeholder={locale === 'zh' ? '物业工程主管' : 'Facility Manager'}
              className="fs-input"
            />
          </div>
        </div>

        {decision === 'signed' ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMethod('signature_pad')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
                  method === 'signature_pad'
                    ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    : 'bg-[var(--fill)] text-[var(--text-2)]'
                }`}
              >
                <PenTool className="h-3.5 w-3.5" />
                {locale === 'zh' ? '屏幕手写签字' : 'Handwritten Signature'}
              </button>
              <button
                type="button"
                onClick={() => setMethod('otp')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
                  method === 'otp'
                    ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    : 'bg-[var(--fill)] text-[var(--text-2)]'
                }`}
              >
                <KeyRound className="h-3.5 w-3.5" />
                {locale === 'zh' ? '一次性验证码' : 'One-Time Passcode'}
              </button>
            </div>

            {method === 'signature_pad' ? (
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-xs text-[var(--text-2)]">
                    {locale === 'zh' ? '请在下方白色区域手写签名' : 'Sign in the box below'}
                  </span>
                  <button
                    type="button"
                    onClick={clearCanvas}
                    className="inline-flex items-center gap-1 text-xs text-[var(--text-2)] hover:text-[var(--text)]"
                  >
                    <Eraser className="h-3.5 w-3.5" />
                    {locale === 'zh' ? '清除' : 'Clear'}
                  </button>
                </div>
                <canvas
                  ref={canvasRef}
                  width={480}
                  height={160}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerLeave={handlePointerUp}
                  className="h-40 w-full touch-none select-none rounded-xl bg-white ring-1 ring-inset ring-black/10"
                />
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '客户一次性确认码（6 位数字）*' : 'Customer OTP Code *'}
                </label>
                <input
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="884216"
                  className="fs-input font-mono tracking-widest"
                />
              </div>
            )}
          </div>
        ) : (
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--danger-text)]">
              {locale === 'zh' ? '拒签理由（必填，将写入返工任务）*' : 'Rejection Reason (Required) *'}
            </label>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder={
                locale === 'zh'
                  ? '例如：试运行 10 分钟后风机仍有高频异响，需二次校准皮带张紧度'
                  : 'Describe why the customer rejected sign-off…'
              }
              className="fs-textarea"
            />
          </div>
        )}
      </div>
    </Modal>
  )
}
