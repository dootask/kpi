import { useEffect, useRef, useState } from 'react'
import {
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { ProviderBadge } from '#/components/StatusBadge'
import { AppDrawer } from '#/components/ui/AppDrawer'
import { AppSelect } from '#/components/ui/AppSelect'
import { apiRequest } from '#/lib/api-client'
import { confirmAction, copyToClipboard, showToast } from '#/lib/dootask'
import { useI18n } from '#/lib/i18n'
import {
  PROVIDER_LIST,
  PROVIDER_TEMPLATES,
  buildCurlExample,
  buildInboundUrl,
} from '#/lib/providers'
import type {
  ConnectorDto,
  ProviderType,
  RoutingRuleRecord,
} from '#/lib/types'

export function ConnectorDrawer({
  open,
  onClose,
  connectorId,
  presetProvider,
  isAdmin,
  onSaved,
  onDeleted,
  onOpenRuleEditor,
  onOpenSimulator,
}: {
  open: boolean
  onClose: () => void
  connectorId: string | null
  presetProvider?: ProviderType
  isAdmin: boolean
  onSaved: () => void
  onDeleted: () => void
  onOpenRuleEditor: (c: ConnectorDto, rule: RoutingRuleRecord | null) => void
  onOpenSimulator: (c: ConnectorDto) => void
}) {
  const { t, locale } = useI18n()
  const isNew = !connectorId

  const [section, setSection] = useState<'basic' | 'rules' | 'guide'>('basic')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [detail, setDetail] = useState<ConnectorDto | null>(null)
  const [rules, setRules] = useState<Array<RoutingRuleRecord>>([])

  const [name, setName] = useState('')
  const [nameError, setNameError] = useState('')
  const [slug, setSlug] = useState('')
  const [provider, setProvider] = useState<ProviderType>('github')
  const [description, setDescription] = useState('')
  const [secretRevealed, setSecretRevealed] = useState(false)
  const [plainSecret, setPlainSecret] = useState('')

  const nameRef = useRef<HTMLInputElement | null>(null)

  async function loadDetail(id: string, reveal = false) {
    setLoading(true)
    try {
      const res = await apiRequest<{
        item: ConnectorDto
        rules: Array<RoutingRuleRecord>
      }>(`/connectors/${id}${reveal ? '?revealSecret=1' : ''}`)
      setDetail(res.item)
      setRules(res.rules ?? [])
      setName(res.item.name)
      setSlug(res.item.slug)
      setProvider(res.item.provider)
      setDescription(res.item.description)
      if (reveal && res.item.secret !== undefined) {
        setPlainSecret(res.item.secret)
        setSecretRevealed(true)
      }
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!open) return
    setSection('basic')
    setNameError('')
    setSecretRevealed(false)
    setPlainSecret('')

    if (connectorId) {
      void loadDetail(connectorId, false)
    } else {
      const p = presetProvider ?? 'github'
      setDetail(null)
      setRules([])
      setProvider(p)
      setName('')
      setSlug('')
      setDescription('')
    }
  }, [open, connectorId, presetProvider])

  async function handleSave() {
    if (!isAdmin) return
    if (!name.trim()) {
      setNameError(locale === 'zh' ? '请输入连接器名称' : 'Name is required')
      setSection('basic')
      nameRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      if (window.matchMedia('(pointer: fine)').matches) {
        nameRef.current?.focus({ preventScroll: true })
      }
      return
    }

    setSaving(true)
    try {
      if (isNew) {
        const res = await apiRequest<{ item: ConnectorDto }>('/connectors', {
          method: 'POST',
          json: {
            name: name.trim(),
            slug: slug.trim() || undefined,
            provider,
            description: description.trim(),
          },
        })
        await showToast(
          'success',
          locale === 'zh' ? '连接器已创建' : 'Connector created',
        )
        setDetail(res.item)
        setPlainSecret(res.item.secret ?? '')
        setSecretRevealed(Boolean(res.item.secret))
        onSaved()
        onClose()
      } else if (detail) {
        await apiRequest(`/connectors/${detail.id}`, {
          method: 'PATCH',
          json: {
            name: name.trim(),
            description: description.trim(),
          },
        })
        await showToast('success', locale === 'zh' ? '已保存修改' : 'Saved')
        onSaved()
        void loadDetail(detail.id, secretRevealed)
      }
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function handleRevealSecret() {
    if (!detail || !isAdmin) return
    if (secretRevealed) {
      setSecretRevealed(false)
      return
    }
    await loadDetail(detail.id, true)
  }

  async function handleCopySecret() {
    if (!detail || !isAdmin) return
    let value = plainSecret
    if (!value) {
      const res = await apiRequest<{ item: ConnectorDto }>(
        `/connectors/${detail.id}?revealSecret=1`,
      )
      value = res.item.secret ?? ''
      setPlainSecret(value)
    }
    if (value && (await copyToClipboard(value))) {
      await showToast('success', t('copied'))
    }
  }

  async function handleRotateSecret() {
    if (!detail || !isAdmin) return
    const ok = await confirmAction({
      title: t('rotateSecret'),
      content: t('confirmRotateSecret', { name: detail.name }),
      okType: 'warning',
    })
    if (!ok) return
    try {
      const res = await apiRequest<{ item: ConnectorDto }>(
        `/connectors/${detail.id}/rotate-secret`,
        { method: 'POST' },
      )
      setDetail(res.item)
      setPlainSecret(res.item.secret ?? '')
      setSecretRevealed(true)
      await showToast(
        'success',
        locale === 'zh' ? '密钥已重置，请及时更新外部平台' : 'Secret rotated',
      )
      onSaved()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleDeleteConnector() {
    if (!detail || !isAdmin) return
    const ok = await confirmAction({
      title: t('delete'),
      content: t('confirmDeleteConnector', { name: detail.name }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await apiRequest(`/connectors/${detail.id}`, { method: 'DELETE' })
      await showToast('success', locale === 'zh' ? '连接器已删除' : 'Deleted')
      onDeleted()
      onClose()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleDeleteRule(rule: RoutingRuleRecord) {
    if (!detail || !isAdmin) return
    const ok = await confirmAction({
      title: t('delete'),
      content: t('confirmDeleteRule', { name: rule.name }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await apiRequest(`/rules/${rule.id}`, { method: 'DELETE' })
      await showToast('success', locale === 'zh' ? '规则已删除' : 'Rule deleted')
      void loadDetail(detail.id, secretRevealed)
      onSaved()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  const tpl = PROVIDER_TEMPLATES[provider]
  const activeDetail = isNew ? null : detail
  const inboundUrl = activeDetail ? buildInboundUrl(activeDetail.slug) : ''

  return (
    <AppDrawer
      open={open}
      onClose={onClose}
      title={
        isNew
          ? t('newConnector')
          : activeDetail?.name || (locale === 'zh' ? '连接器配置' : 'Connector')
      }
      headerActions={
        activeDetail && isAdmin ? (
          <button
            type="button"
            onClick={() => onOpenSimulator(activeDetail)}
            className="wh-btn wh-btn-secondary text-xs"
          >
            <Play className="h-3.5 w-3.5 text-primary-text" />
            <span className="hidden sm:inline">{t('testEvent')}</span>
          </button>
        ) : null
      }
      footer={
        isAdmin ? (
          <div className="flex items-center justify-between gap-2">
            <div>
              {!isNew && activeDetail && (
                <button
                  type="button"
                  onClick={() => void handleDeleteConnector()}
                  className="wh-btn wh-btn-danger"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>{t('delete')}</span>
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="wh-btn wh-btn-secondary"
              >
                {t('close')}
              </button>
              {section === 'basic' && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className="wh-btn wh-btn-primary min-w-[84px]"
                >
                  {saving ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : isNew ? (
                    t('create')
                  ) : (
                    t('save')
                  )}
                </button>
              )}
            </div>
          </div>
        ) : undefined
      }
    >
      {/* 二级分段切换（编辑态） */}
      {!isNew && (
        <div className="wh-no-scrollbar mb-4 inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-[12px] bg-fill p-0.5">
          {(
            [
              ['basic', t('connectorBasic')],
              ['rules', `${t('connectorRules')} (${rules.length})`],
              ['guide', t('connectorGuide')],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSection(key)}
              className={`inline-flex h-[28px] shrink-0 items-center justify-center rounded-[10px] px-3 text-xs font-medium transition-colors ${
                section === key
                  ? 'bg-segment font-semibold text-foreground'
                  : 'text-text-2'
              }`}
              style={
                section === key
                  ? { boxShadow: 'var(--segment-shadow)' }
                  : undefined
              }
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {loading && !activeDetail && !isNew ? (
        <div className="space-y-3">
          <div className="h-32 animate-pulse rounded-xl bg-block-2" />
          <div className="h-32 animate-pulse rounded-xl bg-block-2" />
        </div>
      ) : section === 'basic' ? (
        <div className="space-y-5">
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-text-2">
                {t('connectorProvider')}
              </label>
              {isNew ? (
                <AppSelect
                  value={provider}
                  onValueChange={(v) => setProvider(v as ProviderType)}
                  options={PROVIDER_LIST.map((p) => ({
                    value: p.id,
                    label: `${p.name[locale]} — ${p.signatureHeader}`,
                  }))}
                />
              ) : (
                <div className="flex items-center gap-2 pt-0.5">
                  <ProviderBadge provider={provider} />
                  <span className="text-xs text-text-3">
                    {tpl.signatureMethod}
                  </span>
                </div>
              )}
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-text-2">
                {t('connectorName')} *
              </label>
              <input
                ref={nameRef}
                type="text"
                disabled={!isAdmin}
                value={name}
                onChange={(e) => {
                  setName(e.target.value)
                  if (nameError) setNameError('')
                }}
                placeholder={
                  locale === 'zh'
                    ? '例如：GitHub 后端核心仓库'
                    : 'e.g. GitHub Core Repo'
                }
                className="wh-input"
              />
              {nameError && (
                <p className="text-xs text-danger-text">{nameError}</p>
              )}
            </div>

            {isNew && (
              <div className="space-y-1">
                <label className="block text-xs font-medium text-text-2">
                  {t('connectorSlug')}
                </label>
                <input
                  type="text"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="github-core"
                  className="wh-input font-mono"
                />
              </div>
            )}

            <div className="space-y-1">
              <label className="block text-xs font-medium text-text-2">
                {t('connectorDesc')}
              </label>
              <textarea
                disabled={!isAdmin}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                className="wh-textarea"
              />
            </div>
          </div>

          {/* 入站 URL 与密钥 */}
          {activeDetail && (
            <div className="space-y-3 border-t border-separator pt-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-text-2">
                  {t('inboundUrl')}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={inboundUrl}
                    className="wh-input flex-1 font-mono pointer-fine:text-xs"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (await copyToClipboard(inboundUrl)) {
                        await showToast('success', t('copied'))
                      }
                    }}
                    className="wh-btn wh-btn-secondary wh-btn-icon"
                    title={t('copyUrl')}
                  >
                    <Copy className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-text-2">
                  {t('connectorSecret')} ({tpl.signatureHeader})
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={
                      secretRevealed
                        ? plainSecret
                        : activeDetail.secretMasked || '(未设置密钥)'
                    }
                    className="wh-input flex-1 font-mono pointer-fine:text-xs"
                  />
                  {isAdmin && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleRevealSecret()}
                        className="wh-btn wh-btn-secondary wh-btn-icon"
                        title={
                          secretRevealed ? t('hideSecret') : t('revealSecret')
                        }
                      >
                        {secretRevealed ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopySecret()}
                        className="wh-btn wh-btn-secondary wh-btn-icon"
                        title={t('copied')}
                      >
                        <Copy className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRotateSecret()}
                        className="wh-btn wh-btn-secondary wh-btn-icon"
                        title={t('rotateSecret')}
                      >
                        <RefreshCw className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      ) : section === 'rules' && detail ? (
        <div className="space-y-3">
          {isAdmin && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => onOpenRuleEditor(detail, null)}
                className="wh-btn wh-btn-primary"
              >
                <Plus className="h-4 w-4" />
                <span>{t('addRule')}</span>
              </button>
            </div>
          )}

          {rules.length === 0 ? (
            <div className="rounded-xl bg-block-2 p-8 text-center text-xs text-text-3">
              {t('noRulesYet')}
            </div>
          ) : (
            rules.map((r) => (
              <div key={r.id} className="space-y-2 rounded-xl bg-block-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-fill px-1.5 py-0.5 font-mono text-[11px] text-text-3">
                        #{r.priority}
                      </span>
                      <span className="truncate text-sm font-semibold text-foreground">
                        {r.name}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          r.enabled
                            ? 'bg-primary-soft text-primary-text'
                            : 'bg-fill text-text-3'
                        }`}
                      >
                        {r.enabled ? t('enabled') : t('disabled')}
                      </span>
                      {r.dedupWindowSec > 0 && (
                        <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-medium text-warning-text">
                          {locale === 'zh' ? '去重 ' : 'Dedup '}
                          {r.dedupWindowSec >= 60 && r.dedupWindowSec % 60 === 0
                            ? `${r.dedupWindowSec / 60}m`
                            : `${r.dedupWindowSec}s`}
                        </span>
                      )}
                      {r.quietHoursEnabled && (
                        <span className="rounded-full bg-fill px-2 py-0.5 text-[11px] font-medium text-text-2">
                          {locale === 'zh' ? '静默 ' : 'Quiet '}
                          {r.quietHoursStart}-{r.quietHoursEnd}
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5 text-xs text-text-2">
                      <span>
                        Events:{' '}
                        {r.conditions.eventTypes.length > 0
                          ? r.conditions.eventTypes.join(', ')
                          : '*'}
                      </span>
                      {r.conditions.fieldConditions.map((fc, idx) => (
                        <span
                          key={idx}
                          className="rounded-md bg-fill-subtle px-2 py-0.5 font-mono text-[11px]"
                        >
                          {fc.path} {fc.operator} {fc.value}
                        </span>
                      ))}
                    </div>
                  </div>
                  {isAdmin && (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onOpenRuleEditor(detail, r)}
                        className="wh-btn wh-btn-secondary text-xs"
                      >
                        {t('edit')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteRule(r)}
                        className="wh-btn wh-btn-danger wh-btn-icon"
                        aria-label="Delete rule"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 border-t border-separator pt-2 text-xs text-text-2">
                  {r.actions
                    .filter((a) => a.enabled)
                    .map((a, idx) => (
                      <span
                        key={idx}
                        className="rounded-lg bg-primary-soft px-2.5 py-1 text-primary-text"
                      >
                        {a.type === 'dootask_message'
                          ? a.targetType === 'group'
                            ? `机器人群消息 → ${a.targetDialogName || `群组 #${a.targetDialogId ?? '-'}`}`
                            : `机器人私信 → ${a.targetUserIds.length} 位成员`
                          : a.type === 'dootask_task'
                            ? `自动建任务 → ${a.projectName || `项目 #${a.projectId ?? '-'}`}`
                            : `出站 ${a.method || 'POST'} → ${a.url}`}
                      </span>
                    ))}
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        /* 接入指引 */
        <div className="space-y-5">
          <div className="space-y-2">
            <div className="text-sm font-semibold text-foreground">
              {tpl.name[locale]} {t('connectorGuide')}
            </div>
            <ol className="list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-text-2">
              {tpl.setupSteps[locale].map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>
          </div>

          {activeDetail && (
            <div className="space-y-2 border-t border-separator pt-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-text-2">
                  {t('curlExample')}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    const cmd = buildCurlExample({
                      url: inboundUrl,
                      provider: activeDetail.provider,
                      secret: activeDetail.hasSecret ? 'secret' : '',
                    })
                    if (await copyToClipboard(cmd)) {
                      await showToast('success', t('copied'))
                    }
                  }}
                  className="wh-btn wh-btn-secondary text-xs"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>{locale === 'zh' ? '复制' : 'Copy'}</span>
                </button>
              </div>
              <pre className="overflow-x-auto rounded-xl bg-fill-subtle p-3 font-mono text-[11px] leading-relaxed text-foreground">
                {buildCurlExample({
                  url: inboundUrl,
                  provider: activeDetail.provider,
                  secret: activeDetail.hasSecret ? 'secret' : '',
                })}
              </pre>
            </div>
          )}
        </div>
      )}
    </AppDrawer>
  )
}
