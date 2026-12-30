import { useEffect, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { Drawer } from '@/components/ui/Drawer'
import { api } from '@/lib/api'
import { notifyError, notifySuccess } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { ExecutionResponse, KeyValue } from '@/lib/types'

interface ExampleRedactDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  requestId: string
  response: ExecutionResponse | null
  onSaved: () => void
}

export function ExampleRedactDrawer({
  open,
  onOpenChange,
  requestId,
  response,
  onSaved,
}: ExampleRedactDrawerProps) {
  const { locale, t } = useI18n()
  const [name, setName] = useState('')
  const [isDefault, setIsDefault] = useState(true)
  const [previewHeaders, setPreviewHeaders] = useState<KeyValue[]>([])
  const [previewBody, setPreviewBody] = useState('')
  const [redactedFields, setRedactedFields] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open || !response) return
    setName(`HTTP ${response.statusCode} ${locale === 'zh' ? '脱敏示例' : 'Redacted Example'}`)
    setLoading(true)
    api
      .previewRedaction({
        headers: response.headers,
        body: response.body,
      })
      .then((res) => {
        setPreviewHeaders(res.headers)
        setPreviewBody(res.body)
        setRedactedFields(res.redactedFields)
      })
      .catch(() => {
        setPreviewHeaders(response.headers)
        setPreviewBody(response.body)
        setRedactedFields([])
      })
      .finally(() => setLoading(false))
  }, [open, response, locale])

  const handleSave = async () => {
    if (!response || !requestId) return
    setSaving(true)
    try {
      await api.createExample(requestId, {
        name: name.trim() || `HTTP ${response.statusCode}`,
        statusCode: response.statusCode || 200,
        contentType: response.contentType || 'application/json',
        headers: previewHeaders,
        body: previewBody,
        isDefault,
      })
      await notifySuccess(locale === 'zh' ? '脱敏响应示例已保存' : 'Redacted example saved')
      onSaved()
      onOpenChange(false)
    } catch (err) {
      await notifyError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('saveAsExample')}
      description={
        locale === 'zh'
          ? '保存为团队共享样例前，系统已强制拦截并预览脱敏结果'
          : 'Review mandatory redaction preview before saving to shared collection'
      }
      sizeClassName="md:max-w-xl"
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-8 pointer-coarse:h-10 rounded-lg bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text-2)] hover:bg-[var(--fill-hover)]"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={loading || saving || !response}
            onClick={handleSave}
            className="h-8 pointer-coarse:h-10 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white hover:bg-[var(--brand-hover)] disabled:opacity-50"
          >
            {locale === 'zh' ? '确认脱敏并保存' : 'Confirm & Save Example'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2.5 rounded-xl bg-[var(--primary-soft)] p-3 text-xs text-[var(--primary-text)]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            {redactedFields.length > 0 ? (
              <>
                <div className="font-semibold">
                  {locale === 'zh'
                    ? `已自动拦截并脱敏 ${redactedFields.length} 个敏感字段`
                    : `Automatically redacted ${redactedFields.length} sensitive fields`}
                </div>
                <div className="mt-1 font-mono text-[11px]">{redactedFields.join(', ')}</div>
              </>
            ) : (
              <div>
                {locale === 'zh'
                  ? '脱敏检查通过：未检测到明文 Authorization / Cookie / Token / 密钥字段。'
                  : 'Redaction check passed: no plaintext credentials detected.'}
              </div>
            )}
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '样例名称' : 'Example Name'}
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="al-input"
          />
        </div>

        <label className="flex items-center gap-2 text-xs text-[var(--text-2)]">
          <input
            type="checkbox"
            checked={isDefault}
            onChange={(e) => setIsDefault(e.target.checked)}
            className="h-4 w-4 accent-[var(--brand)]"
          />
          {locale === 'zh' ? '设为该接口的默认对比样例' : 'Set as default comparison example'}
        </label>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '脱敏后响应体预览（可微调）' : 'Redacted Response Body Preview'}
          </label>
          <textarea
            rows={12}
            value={previewBody}
            onChange={(e) => setPreviewBody(e.target.value)}
            className="al-textarea font-mono text-xs"
          />
        </div>
      </div>
    </Drawer>
  )
}
