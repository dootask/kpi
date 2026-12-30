import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  CalendarClock,
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Pencil,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react'
import {
  CredentialTypeBadge,
  ExpiryBadge,
  RoleBadge,
  StrengthBadge,
} from '#/components/VaultBadges'
import { deleteItemApi, fetchItemTotpApi, revealItemApi } from '#/lib/api'
import { useBackLayer } from '#/lib/back-intercept'
import {
  confirmAction,
  copyToClipboard,
  formatTaskContentHtml,
  openDooTaskAddTask,
  openExternalUrl,
  showToast,
} from '#/lib/dootask'
import { holdDrawerCapsule } from '#/lib/host-layout'
import { useLocale } from '#/lib/i18n'
import { useAnimatedPresence } from '#/lib/use-animated-presence'
import type { CredentialMeta, SecretPayload, TotpResult } from '#/lib/types'

interface Props {
  item: CredentialMeta | null
  onClose: () => void
  onEdit: (item: CredentialMeta) => void
  onDeleted: (itemId: string) => void
}

function TotpCountdownRing({
  remaining,
  period,
}: {
  remaining: number
  period: number
}) {
  const radius = 16
  const circumference = 2 * Math.PI * radius
  const ratio = Math.max(0, Math.min(1, remaining / Math.max(1, period)))
  const offset = circumference * (1 - ratio)
  const urgent = remaining <= 5

  return (
    <div className="relative flex h-10 w-10 items-center justify-center shrink-0">
      <svg className="h-10 w-10 -rotate-90" viewBox="0 0 40 40">
        <circle
          cx="20"
          cy="20"
          r={radius}
          fill="none"
          stroke="var(--fill-strong)"
          strokeWidth="3.5"
        />
        <circle
          cx="20"
          cy="20"
          r={radius}
          fill="none"
          stroke={urgent ? 'var(--danger)' : 'var(--brand)'}
          strokeWidth="3.5"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          className="transition-[stroke-dashoffset] duration-500 ease-linear"
        />
      </svg>
      <span
        className={`absolute text-[11px] font-semibold tabular-nums ${
          urgent ? 'text-[var(--danger-text)]' : 'text-[var(--text-2)]'
        }`}
      >
        {remaining}
      </span>
    </div>
  )
}

export function CredentialDetailDrawer({
  item,
  onClose,
  onEdit,
  onDeleted,
}: Props) {
  const { t } = useLocale()
  const isOpen = Boolean(item)
  const { mounted, state: animState } = useAnimatedPresence(isOpen, 200)
  const retainedItemRef = useRef<CredentialMeta | null>(item)
  if (isOpen && item) {
    retainedItemRef.current = item
  }
  const [secrets, setSecrets] = useState<SecretPayload | null>(null)
  const [revealing, setRevealing] = useState(false)
  const [totp, setTotp] = useState<TotpResult | null>(null)
  const [totpRemaining, setTotpRemaining] = useState<number>(0)
  const [totpLoading, setTotpLoading] = useState(false)
  const [copiedField, setCopiedField] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  useBackLayer(isOpen, onClose)

  useEffect(() => {
    if (!isOpen) return
    return holdDrawerCapsule()
  }, [isOpen])

  // 切换到另一条凭据时清空已解密的敏感数据（关闭退场过程冻结内容，退场结束后再清理）
  useEffect(() => {
    if (!item?.id) return
    setSecrets(null)
    setTotp(null)
    setTotpRemaining(0)
    setCopiedField(null)
  }, [item?.id])

  useEffect(() => {
    if (mounted) return
    setSecrets(null)
    setTotp(null)
    setTotpRemaining(0)
    setCopiedField(null)
  }, [mounted])

  // 明文展示 60 秒后自动重新遮罩
  useEffect(() => {
    if (!secrets) return
    const timer = window.setTimeout(() => {
      setSecrets(null)
    }, 60_000)
    return () => window.clearTimeout(timer)
  }, [secrets])

  // TOTP 倒计时并在归零时自动刷新（仅在用户已主动激活查看时）
  useEffect(() => {
    if (!totp || !item) return
    const interval = window.setInterval(() => {
      setTotpRemaining((prev) => {
        if (prev <= 1) {
          void fetchItemTotpApi(item.id, { action: 'totp' })
            .then((res) => {
              setTotp(res.totp)
              setTotpRemaining(res.totp.remainingSeconds)
            })
            .catch(() => {})
          return totp.period
        }
        return prev - 1
      })
    }, 1000)
    return () => window.clearInterval(interval)
  }, [totp, item])

  const activeItem = isOpen ? item : retainedItemRef.current
  if (!mounted || !activeItem) return null
  const canEdit = activeItem.myRole === 'editor' || activeItem.myRole === 'admin'
  const canDelete = activeItem.myRole === 'admin'

  async function handleRevealToggle() {
    if (!item) return
    if (secrets) {
      setSecrets(null)
      return
    }
    setRevealing(true)
    try {
      const res = await revealItemApi(item.id, { action: 'view', field: 'all' })
      setSecrets(res.secrets)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setRevealing(false)
    }
  }

  async function handleCopySecretField(
    field: keyof SecretPayload,
    label: string,
  ) {
    if (!item) return
    try {
      const res = await revealItemApi(item.id, {
        action: 'copy',
        field: label,
      })
      const value = res.secrets[field]
      if (!value) return
      const ok = await copyToClipboard(value)
      if (ok) {
        setCopiedField(field)
        window.setTimeout(() => setCopiedField(null), 1800)
        await showToast('success', t('copied'))
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleCopyPlain(value: string, key: string) {
    if (!value) return
    const ok = await copyToClipboard(value)
    if (ok) {
      setCopiedField(key)
      window.setTimeout(() => setCopiedField(null), 1800)
      await showToast('success', t('copiedPlain'))
    }
  }

  async function handleFetchTotp(copyAfter = false) {
    if (!item) return
    setTotpLoading(true)
    try {
      const res = await fetchItemTotpApi(item.id, {
        action: copyAfter ? 'copy' : 'totp',
      })
      setTotp(res.totp)
      setTotpRemaining(res.totp.remainingSeconds)
      if (copyAfter) {
        const ok = await copyToClipboard(res.totp.code)
        if (ok) {
          setCopiedField('totp')
          window.setTimeout(() => setCopiedField(null), 1800)
          await showToast('success', t('copied'))
        }
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setTotpLoading(false)
    }
  }

  async function handleCreateRotationTask() {
    if (!item) return
    const contentLines = [
      '请安排轮换以下团队凭据（切勿在任务描述中粘贴明文密钥）：',
      `- 凭据名称：${item.title}`,
      `- 所属保险库：${item.vaultName}`,
      item.username ? `- 账号：${item.username}` : null,
      item.host ? `- 主机：${item.host}${item.port ? `:${item.port}` : ''}` : null,
      item.expiresAt ? `- 到期/轮换日期：${item.expiresAt}` : null,
      '完成后请前往「密钥保险箱」更新最新密钥与下次轮换日期。',
    ].filter((line): line is string => Boolean(line))

    const result = await openDooTaskAddTask({
      name: `【密钥轮换】${item.title}`,
      content: formatTaskContentHtml(contentLines),
    })
    if (result === 'unsupported') {
      await showToast('info', t('rotationTaskStandalone'))
    }
  }

  async function handleDelete() {
    if (!item || deleting) return
    const ok = await confirmAction({
      title: t('confirmDeleteItemTitle'),
      content: t('confirmDeleteItemBody', { title: item.title }),
      okType: 'danger',
    })
    if (!ok) return
    setDeleting(true)
    try {
      await deleteItemApi(item.id)
      await showToast('success', t('itemDeleted'))
      onDeleted(item.id)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setDeleting(false)
    }
  }

  const allSecretFields: Array<{
    key: keyof SecretPayload
    label: string
    present: boolean
    multiline?: boolean
  }> = [
    { key: 'password', label: t('fieldPassword'), present: activeItem.hasPassword },
    { key: 'apiKey', label: t('fieldApiKey'), present: activeItem.hasApiKey },
    {
      key: 'privateKey',
      label: t('fieldPrivateKey'),
      present: activeItem.hasPrivateKey,
      multiline: true,
    },
    {
      key: 'certificate',
      label: t('fieldCertificate'),
      present: activeItem.hasCertificate,
      multiline: true,
    },
    {
      key: 'passphrase',
      label: t('fieldPassphrase'),
      present: Boolean(secrets?.passphrase),
    },
    {
      key: 'notes',
      label: t('fieldNotes'),
      present: activeItem.hasNotes,
      multiline: true,
    },
  ]
  const secretFields = allSecretFields.filter((f) => f.present)

  const formattedCode = totp
    ? totp.code.length === 6
      ? `${totp.code.slice(0, 3)} ${totp.code.slice(3)}`
      : totp.code
    : ''

  const drawerNode = (
    <div
      data-state={animState}
      className="vt-backdrop fixed inset-0 z-50 flex justify-end bg-[var(--mask)]"
    >
      <div className="flex-1" onClick={onClose} />
      <aside
        role="dialog"
        aria-modal="true"
        data-state={animState}
        aria-label={activeItem.title}
        className="vt-drawer-panel flex h-full w-full max-w-[540px] flex-col bg-[var(--block)] shadow-[var(--drawer-shadow)]"
      >
        {/* 顶栏：左侧关闭按钮，右侧避让宿主胶囊 */}
        <header className="vt-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--fill)] text-[var(--text)] vt-hover-fill"
            aria-label="Close"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-semibold text-[var(--text)]">
              {activeItem.title}
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            {canEdit && (
              <button
                type="button"
                onClick={() => onEdit(activeItem)}
                className="vt-header-btn inline-flex items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] vt-hover-fill"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>{t('edit')}</span>
              </button>
            )}
            {canDelete && (
              <button
                type="button"
                onClick={() => void handleDelete()}
                disabled={deleting}
                className="vt-header-btn inline-flex items-center justify-center rounded-lg bg-[var(--danger-soft)] px-2 text-[var(--danger-text)]"
                title={t('delete')}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </header>

        {/* 内容滚动区 */}
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
          {/* 元信息标签条 */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <CredentialTypeBadge type={activeItem.type} />
              <span className="inline-flex items-center gap-1.5 rounded-md bg-[var(--fill)] px-2 py-0.5 text-xs font-medium text-[var(--text-2)]">
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: activeItem.vaultColor }}
                />
                {activeItem.vaultName}
              </span>
              <RoleBadge role={activeItem.myRole} />
              <StrengthBadge strength={activeItem.passwordStrength} />
            </div>

            {activeItem.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {activeItem.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-md bg-[var(--fill-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-2)]"
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            )}

            {/* 账号 / 网址 / 主机 */}
            <div className="space-y-2 pt-1">
              {activeItem.username && (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-[var(--block-2)] px-3 py-2">
                  <div className="min-w-0">
                    <div className="text-[11px] text-[var(--text-3)]">
                      {t('fieldUsername')}
                    </div>
                    <div className="truncate font-mono text-sm text-[var(--text)]">
                      {activeItem.username}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyPlain(activeItem.username, 'username')}
                    className="inline-flex h-7 items-center gap-1 rounded-md bg-[var(--fill)] px-2 text-xs text-[var(--text-2)] vt-hover-fill shrink-0"
                  >
                    {copiedField === 'username' ? (
                      <Check className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {t('copySecret')}
                  </button>
                </div>
              )}

              {activeItem.url && (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-[var(--block-2)] px-3 py-2">
                  <div className="min-w-0">
                    <div className="text-[11px] text-[var(--text-3)]">
                      {t('fieldUrl')}
                    </div>
                    <div className="truncate text-sm text-[var(--link)]">
                      {activeItem.url}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void openExternalUrl(activeItem.url)}
                    className="inline-flex h-7 items-center gap-1 rounded-md bg-[var(--info-soft)] px-2.5 text-xs font-medium text-[var(--info-text)] shrink-0"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    {t('openUrl')}
                  </button>
                </div>
              )}

              {(activeItem.host || activeItem.port) && (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-[var(--block-2)] px-3 py-2">
                  <div className="min-w-0">
                    <div className="text-[11px] text-[var(--text-3)]">
                      {t('fieldHost')}
                    </div>
                    <div className="truncate font-mono text-sm text-[var(--text)]">
                      {activeItem.host}
                      {activeItem.port ? `:${activeItem.port}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyPlain(
                        `${activeItem.host}${activeItem.port ? `:${activeItem.port}` : ''}`,
                        'host',
                      )
                    }
                    className="inline-flex h-7 items-center gap-1 rounded-md bg-[var(--fill)] px-2 text-xs text-[var(--text-2)] vt-hover-fill shrink-0"
                  >
                    {copiedField === 'host' ? (
                      <Check className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {t('copySecret')}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* 共享 TOTP 2FA 动态验证码 */}
          {activeItem.hasTotp && (
            <div className="border-t border-[var(--separator)] pt-4">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                  <ShieldCheck className="h-4 w-4 text-[var(--primary-text)]" />
                  <span>{t('totpLiveTitle')}</span>
                </div>
                {totp && (
                  <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                    {t('totpSecondsLeft', { s: totpRemaining })}
                  </span>
                )}
              </div>

              {totp ? (
                <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--primary-soft)] px-3.5 py-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <TotpCountdownRing
                      remaining={totpRemaining}
                      period={totp.period}
                    />
                    <div className="font-mono text-2xl font-bold tracking-[0.18em] text-[var(--primary-text)] tabular-nums">
                      {formattedCode}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleFetchTotp(true)}
                    disabled={totpLoading}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white vt-hover-primary shrink-0"
                  >
                    {copiedField === 'totp' ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{t('copySecret')}</span>
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleFetchTotp(false)}
                    disabled={totpLoading}
                    className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-[13px] md:text-xs font-medium text-white vt-hover-primary whitespace-nowrap shrink-0"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 shrink-0 ${totpLoading ? 'animate-spin' : ''}`}
                    />
                    <span>{t('fetchTotp')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleFetchTotp(true)}
                    disabled={totpLoading}
                    className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3.5 text-[13px] md:text-xs font-medium text-[var(--text)] vt-hover-fill whitespace-nowrap shrink-0"
                  >
                    <Copy className="h-3.5 w-3.5 shrink-0" />
                    <span>{t('copySecret')}</span>
                  </button>
                </div>
              )}
              <p className="mt-2 text-[11px] text-[var(--text-3)]">
                {t('totpHint')}
              </p>
            </div>
          )}

          {/* 加密敏感字段区域（默认脱敏，显式点击后审计解密） */}
          <div className="space-y-2.5 border-t border-[var(--separator)] pt-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                <KeyRound className="h-4 w-4 text-[var(--primary-text)]" />
                <span>AES-256-GCM</span>
              </div>
              {secretFields.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleRevealToggle()}
                  disabled={revealing}
                  className="inline-flex h-7 items-center gap-1 rounded-md bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] vt-hover-fill"
                >
                  {secrets ? (
                    <>
                      <EyeOff className="h-3.5 w-3.5" />
                      <span>{t('hideSecret')}</span>
                    </>
                  ) : (
                    <>
                      <Eye className="h-3.5 w-3.5" />
                      <span>{t('revealSecret')}</span>
                    </>
                  )}
                </button>
              )}
            </div>

            <p className="text-[11px] text-[var(--text-3)]">{t('auditHint')}</p>

            {secretFields.map((field) => {
              const revealedVal = secrets?.[field.key]
              return (
                <div
                  key={field.key}
                  className="rounded-lg bg-[var(--block-2)] p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--text-2)]">
                      {field.label}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopySecretField(field.key, field.label)
                      }
                      className="inline-flex h-7 items-center gap-1 rounded-md bg-[var(--fill)] px-2 text-xs text-[var(--text)] vt-hover-fill"
                    >
                      {copiedField === field.key ? (
                        <Check className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {t('copySecret')}
                    </button>
                  </div>
                  {revealedVal ? (
                    field.multiline ? (
                      <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-md bg-[var(--block)] p-2.5 font-mono text-xs text-[var(--text)]">
                        {revealedVal}
                      </pre>
                    ) : (
                      <div className="break-all rounded-md bg-[var(--block)] px-2.5 py-2 font-mono text-sm text-[var(--text)]">
                        {revealedVal}
                      </div>
                    )
                  ) : (
                    <div className="font-mono text-sm tracking-widest text-[var(--text-3)] select-none">
                      ••••••••••••••••
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          {/* 到期与轮换任务联动 */}
          <div className="border-t border-[var(--separator)] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {activeItem.expiryStatus === 'expired' ||
                activeItem.expiryStatus === 'expiring' ? (
                  <ShieldAlert className="h-4 w-4 text-[var(--warning-text)]" />
                ) : (
                  <CalendarClock className="h-4 w-4 text-[var(--text-3)]" />
                )}
                <ExpiryBadge
                  status={activeItem.expiryStatus}
                  daysLeft={activeItem.daysLeft}
                  expiresAt={activeItem.expiresAt}
                />
              </div>
              <button
                type="button"
                onClick={() => void handleCreateRotationTask()}
                className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3.5 text-xs pointer-coarse:text-[13px] font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)] transition-colors whitespace-nowrap shrink-0"
              >
                <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                <span>{t('createRotationTask')}</span>
              </button>
            </div>
          </div>
        </div>
      </aside>
    </div>
  )

  return typeof document !== 'undefined'
    ? createPortal(drawerNode, document.body)
    : drawerNode
}
