import { useEffect, useState } from 'react'
import { Plus, Send, Trash2, UserPlus } from 'lucide-react'
import { createEnvelope } from '@/lib/api'
import { pickUsersSafe, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { Drawer } from '@/components/Drawer'
import { AppSelect } from '@/components/AppSelect'
import type { Envelope, Template } from '@/lib/types'

interface RecipientRow {
  roleKey: string
  roleLabel: string
  roleType: 'signer' | 'cc'
  stepOrder: number
  authLevel: 'internal_host' | 'external_passcode' | 'external_otp'
  userId: number
  name: string
  email: string
  passcode: string
}

interface SendEnvelopeDrawerProps {
  open: boolean
  templates: Template[]
  initialTemplateId?: string
  onClose: () => void
  onCreated: (env: Envelope) => void
}

export function SendEnvelopeDrawer({
  open,
  templates,
  initialTemplateId,
  onClose,
  onCreated,
}: SendEnvelopeDrawerProps) {
  const { t } = useI18n()
  const activeTemplates = templates.filter((tpl) => tpl.status === 'active')
  const [templateId, setTemplateId] = useState(initialTemplateId || activeTemplates[0]?.id || '')
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [expiresDate, setExpiresDate] = useState(() => {
    const d = new Date(Date.now() + 14 * 86400 * 1000)
    return d.toISOString().slice(0, 10)
  })
  const [recipients, setRecipients] = useState<RecipientRow[]>([])
  const [variables, setVariables] = useState<Record<string, string>>({})
  const [submitting, setSubmitting] = useState(false)

  const selectedTpl = activeTemplates.find((tpl) => tpl.id === templateId) ?? activeTemplates[0]

  useEffect(() => {
    if (!open) return
    const tid = initialTemplateId || activeTemplates[0]?.id || ''
    setTemplateId(tid)
  }, [open, initialTemplateId])

  useEffect(() => {
    if (!selectedTpl) return
    setTitle(`${selectedTpl.name} - ${new Date().toISOString().slice(0, 10)}`)
    setRecipients(
      selectedTpl.roles.map((r) => ({
        roleKey: r.roleKey,
        roleLabel: r.roleLabel,
        roleType: r.roleType,
        stepOrder: r.stepOrder || 1,
        authLevel: 'internal_host',
        userId: 0,
        name: '',
        email: '',
        passcode: '',
      })),
    )
    const vInit: Record<string, string> = {}
    for (const v of selectedTpl.variables ?? []) {
      vInit[v.key] = v.defaultValue || ''
    }
    setVariables(vInit)
  }, [selectedTpl?.id, open])

  const pickMember = async (idx: number) => {
    const res = await pickUsersSafe({
      selected: recipients[idx]?.userId ? [recipients[idx].userId] : [],
      max: 1,
      title: `选择 ${recipients[idx]?.roleLabel || '签署人'}`,
    })
    if (res.status === 'picked' && res.users[0]) {
      const picked = res.users[0]
      setRecipients((prev) =>
        prev.map((r, i) =>
          i === idx
            ? {
                ...r,
                authLevel: 'internal_host',
                userId: picked.userid,
                name: picked.nickname,
                email: picked.email ?? r.email,
              }
            : r,
        ),
      )
    }
  }

  const handleSubmit = async (sendNow: boolean) => {
    if (!selectedTpl) {
      void showToast('warning', '请先上传并选择 PDF 模板')
      return
    }
    if (!title.trim()) {
      void showToast('warning', '请输入信封标题')
      return
    }
    for (const r of recipients) {
      if (!r.name.trim()) {
        void showToast('warning', `请完善「${r.roleLabel}」的姓名`)
        return
      }
      if (r.authLevel === 'internal_host' && r.userId <= 0) {
        void showToast('warning', `「${r.roleLabel}」为内部签署人，请从组织架构选人或切换为外部签署`)
        return
      }
    }

    setSubmitting(true)
    try {
      const env = await createEnvelope({
        title: title.trim(),
        message: message.trim(),
        templateId: selectedTpl.id,
        expiresAt: expiresDate ? `${expiresDate}T23:59:59Z` : undefined,
        sendNow,
        variables,
        recipients: recipients.map((r) => ({
          roleKey: r.roleKey,
          roleLabel: r.roleLabel,
          roleType: r.roleType,
          stepOrder: Math.max(1, Number(r.stepOrder) || 1),
          authLevel: r.authLevel,
          userId: r.authLevel === 'internal_host' ? r.userId : 0,
          name: r.name.trim(),
          email: r.email.trim(),
          passcode: r.authLevel === 'external_passcode' ? r.passcode.trim() : '',
        })),
      })
      void showToast('success', sendNow ? '签约信封已发送' : '草稿已保存')
      onCreated(env)
      onClose()
    } catch (err) {
      void showToast('error', String(err instanceof Error ? err.message : err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={t('newEnvelope')}
      subtitle="配置签署顺序（同序并签 / 跨序串签 / 抄送）与认证级别"
      widthClass="md:w-[620px]"
      footer={
        <>
          <button type="button" onClick={onClose} className="es-btn-secondary">
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={submitting || !selectedTpl}
            onClick={() => handleSubmit(false)}
            className="es-btn-secondary"
          >
            保存草稿
          </button>
          <button
            type="button"
            disabled={submitting || !selectedTpl}
            onClick={() => handleSubmit(true)}
            className="es-btn-primary"
          >
            <Send className="h-3.5 w-3.5" />
            立即发送
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            选择模板
          </label>
          <AppSelect
            value={templateId}
            onValueChange={setTemplateId}
            placeholder="请选择 PDF 模板"
            options={activeTemplates.map((tpl) => ({
              value: tpl.id,
              label: `${tpl.name} (v${tpl.version} · ${tpl.pageCount}页)`,
            }))}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              文件标题
            </label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：劳动合同 - 张三"
              className="es-input"
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              签署截止日
            </label>
            <input
              type="date"
              value={expiresDate}
              onChange={(e) => setExpiresDate(e.target.value)}
              className="es-input"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            签署附言（可选）
          </label>
          <input
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="请仔细阅读后完成电子签署"
            className="es-input"
          />
        </div>

        {/* Recipients & Sequential/Parallel Ordering */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text-2)]">
              签署人与抄送列表（相同步骤号并签，递增步骤号串签）
            </span>
            <button
              type="button"
              onClick={() =>
                setRecipients((prev) => [
                  ...prev,
                  {
                    roleKey: `cc_${prev.length + 1}`,
                    roleLabel: '抄送归档',
                    roleType: 'cc',
                    stepOrder: 99,
                    authLevel: 'internal_host',
                    userId: 0,
                    name: '',
                    email: '',
                    passcode: '',
                  },
                ])
              }
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft)]"
            >
              <Plus className="h-3.5 w-3.5" />
              加抄送/签署人
            </button>
          </div>

          <div className="space-y-3">
            {recipients.map((r, idx) => (
              <div
                key={`${r.roleKey}-${idx}`}
                className="space-y-2.5 border-b border-[var(--separator)] pb-3 last:border-b-0"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-[var(--fill)] px-2 py-0.5 text-xs font-medium text-[var(--text)]">
                      {r.roleLabel}
                    </span>
                    <div className="w-24">
                      <AppSelect
                        value={r.roleType}
                        onValueChange={(val) =>
                          setRecipients((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, roleType: val as 'signer' | 'cc' } : item,
                            ),
                          )
                        }
                        options={[
                          { value: 'signer', label: t('roleSigner') },
                          { value: 'cc', label: t('roleCC') },
                        ]}
                      />
                    </div>
                    {r.roleType === 'signer' && (
                      <div className="flex items-center gap-1">
                        <span className="text-xs text-[var(--text-3)]">步骤</span>
                        <input
                          type="number"
                          min={1}
                          max={20}
                          value={r.stepOrder}
                          onChange={(e) =>
                            setRecipients((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, stepOrder: Number(e.target.value) || 1 } : item,
                              ),
                            )
                          }
                          className="es-input !w-14 text-center tabular-nums"
                        />
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div className="w-36">
                      <AppSelect
                        value={r.authLevel}
                        onValueChange={(val) =>
                          setRecipients((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? {
                                    ...item,
                                    authLevel: val as RecipientRow['authLevel'],
                                  }
                                : item,
                            ),
                          )
                        }
                        options={[
                          { value: 'internal_host', label: '内部工作台身份' },
                          { value: 'external_passcode', label: '外部链接+口令' },
                          { value: 'external_otp', label: '外部链接+验证码' },
                        ]}
                      />
                    </div>
                    {recipients.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setRecipients((prev) => prev.filter((_, i) => i !== idx))}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {r.authLevel === 'internal_host' ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => pickMember(idx)}
                      className="es-btn-secondary shrink-0"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      从组织架构选人
                    </button>
                    <input
                      value={r.name}
                      onChange={(e) =>
                        setRecipients((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item)),
                        )
                      }
                      placeholder="已选成员姓名"
                      className="es-input"
                    />
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <input
                      value={r.name}
                      onChange={(e) =>
                        setRecipients((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item)),
                        )
                      }
                      placeholder="签署人姓名 *"
                      className="es-input"
                    />
                    <input
                      value={r.email}
                      onChange={(e) =>
                        setRecipients((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, email: e.target.value } : item)),
                        )
                      }
                      placeholder="联系邮箱"
                      className="es-input"
                    />
                    {r.authLevel === 'external_passcode' && (
                      <input
                        value={r.passcode}
                        onChange={(e) =>
                          setRecipients((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, passcode: e.target.value } : item)),
                          )
                        }
                        placeholder="另送口令（可选）"
                        className="es-input"
                      />
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Prefill Variables */}
        {selectedTpl && selectedTpl.variables.length > 0 && (
          <div>
            <div className="mb-2 text-xs font-semibold text-[var(--text-2)]">预填变量值</div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {selectedTpl.variables.map((v) => (
                <div key={v.key}>
                  <label className="mb-1 block text-xs text-[var(--text-3)]">
                    {v.label} ({v.key})
                  </label>
                  <input
                    value={variables[v.key] ?? ''}
                    onChange={(e) =>
                      setVariables((prev) => ({ ...prev, [v.key]: e.target.value }))
                    }
                    className="es-input"
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Drawer>
  )
}
