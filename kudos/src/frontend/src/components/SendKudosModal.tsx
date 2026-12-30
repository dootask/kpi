import { useEffect, useState } from 'react'
import {
  AlertCircle,
  Check,
  Coins,
  Send,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import {
  BADGE_COLOR_STYLES,
  UserChip,
  ValueBadgeIcon,
} from '@/components/KudosBadges'
import { createKudosApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { pickDooTaskUsers, showToast, useDooTask } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  AuthUser,
  CultureSettings,
  KudosPost,
  UserLite,
  UserWalletSummary,
  ValueBadge,
} from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

const POINT_PRESETS = [10, 20, 30, 50]

const DEMO_COLLEAGUES: Array<UserLite> = [
  { userid: 9001, nickname: '林知夏' },
  { userid: 9002, nickname: '周明远' },
  { userid: 9003, nickname: '陈思琪' },
  { userid: 9004, nickname: '赵启航' },
  { userid: 9005, nickname: '许若涵' },
  { userid: 9006, nickname: '吴景行' },
]

interface SendKudosModalProps {
  open: boolean
  currentUser: AuthUser | null
  wallet: UserWalletSummary | null
  settings: CultureSettings | null
  badges: Array<ValueBadge>
  onClose: () => void
  onSent: (post: KudosPost, wallet: UserWalletSummary) => void
}

export function SendKudosModal({
  open,
  currentUser,
  wallet,
  settings,
  badges,
  onClose,
  onSent,
}: SendKudosModalProps) {
  const { locale, t } = useLocale()
  const { hosted } = useDooTask()
  const { rendered, state } = useAnimatedPresence(open, 200)
  useBackLayer(open, onClose)

  const [recipients, setRecipients] = useState<Array<UserLite>>([])
  const [badgeId, setBadgeId] = useState<string>('')
  const [pointsEach, setPointsEach] = useState<number>(20)
  const [message, setMessage] = useState('')
  const [syncToWall, setSyncToWall] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    setRecipients([])
    setBadgeId(badges[0]?.id ?? '')
    setPointsEach(20)
    setMessage('')
    setSyncToWall(settings?.wallSyncEnabled ?? true)
  }, [open, badges, settings])

  if (!rendered) return null

  const limit = wallet?.monthlyLimit ?? 100
  const remaining = wallet?.monthlyRemaining ?? limit
  const totalCost = Math.max(1, recipients.length) * Math.max(0, pointsEach)
  const exceeded = recipients.length > 0 && totalCost > remaining

  async function handlePickUsers() {
    const picked = await pickDooTaskUsers({
      selected: recipients.map((r) => r.userid),
      max: 10,
    })
    if (!picked) return
    const myId = currentUser?.userid ?? 0
    let skippedSelf = false
    const filtered = picked.filter((u) => {
      if (myId > 0 && u.userid === myId) {
        skippedSelf = true
        return false
      }
      return true
    })
    if (skippedSelf) {
      void showToast('warning', t('recipientSelfBlocked'))
    }
    setRecipients(filtered)
  }

  function toggleDemoColleague(u: UserLite) {
    if (currentUser && u.userid === currentUser.userid) {
      void showToast('warning', t('recipientSelfBlocked'))
      return
    }
    setRecipients((prev) =>
      prev.some((x) => x.userid === u.userid)
        ? prev.filter((x) => x.userid !== u.userid)
        : [...prev, u],
    )
  }

  async function handleSubmit() {
    if (recipients.length === 0 || !badgeId || !message.trim() || exceeded) {
      return
    }
    setSubmitting(true)
    try {
      const res = await createKudosApi({
        recipients,
        badgeId,
        pointsEach,
        message: message.trim(),
        syncToWall,
      })
      void showToast('success', t('kudosSentToast', { total: res.post.totalPoints }))
      onSent(res.post, res.wallet)
      onClose()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      data-state={state}
      onClick={onClose}
      className="kd-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[var(--mask)] px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
    >
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        onClick={(e) => e.stopPropagation()}
        className="kd-modal-panel flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-[var(--overlay)] text-[var(--text)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--separator)] px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[var(--text)]">
              {t('sendModalTitle')}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-3)]">
              {t('sendModalSubtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] transition kd-hover-fill hover:text-[var(--text)]"
            aria-label={t('close')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* 选人 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-[var(--text)]">
                {t('fieldRecipients')} *
              </label>
              {hosted && (
                <button
                  type="button"
                  onClick={() => void handlePickUsers()}
                  className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)]"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>
                    {recipients.length > 0
                      ? t('addMoreRecipients')
                      : t('selectRecipientsBtn')}
                  </span>
                </button>
              )}
            </div>

            {recipients.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-[var(--fill-subtle)] p-2.5">
                {recipients.map((u) => (
                  <UserChip
                    key={u.userid}
                    userid={u.userid}
                    name={u.nickname}
                    avatar={u.avatar}
                    onRemove={() =>
                      setRecipients((prev) =>
                        prev.filter((x) => x.userid !== u.userid),
                      )
                    }
                  />
                ))}
              </div>
            ) : hosted ? (
              <button
                type="button"
                onClick={() => void handlePickUsers()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--separator)] bg-[var(--fill-subtle)] px-4 py-3 text-xs font-medium text-[var(--text-2)] transition kd-hover-fill hover:text-[var(--text)]"
              >
                <Users className="h-4 w-4 text-[var(--primary-text)]" />
                <span>{t('selectRecipientsBtn')}</span>
              </button>
            ) : null}

            {!hosted && (
              <div className="space-y-1.5">
                <p className="text-[11px] text-[var(--text-3)]">
                  {t('standaloneAddTip')}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {DEMO_COLLEAGUES.map((u) => {
                    const selected = recipients.some(
                      (x) => x.userid === u.userid,
                    )
                    return (
                      <button
                        key={u.userid}
                        type="button"
                        onClick={() => toggleDemoColleague(u)}
                        className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium transition ${
                          selected
                            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] ring-1 ring-[var(--brand)]'
                            : 'bg-[var(--fill)] text-[var(--text-2)] kd-hover-fill'
                        }`}
                      >
                        {selected && <Check className="h-3 w-3" />}
                        <span>{u.nickname}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          {/* 价值观徽章 */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[var(--text)]">
              {t('fieldBadge')} *
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {badges.map((b) => {
                const active = badgeId === b.id
                const style =
                  BADGE_COLOR_STYLES[b.color] ?? BADGE_COLOR_STYLES.emerald
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setBadgeId(b.id)}
                    className={`flex items-center gap-2 rounded-xl px-3 py-2.5 text-left transition ${
                      active
                        ? 'bg-[var(--primary-soft)] ring-[1.5px] ring-inset ring-[var(--brand)]'
                        : 'bg-[var(--fill-subtle)] kd-hover-fill'
                    }`}
                  >
                    <span
                      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${style.bg} ${style.text}`}
                    >
                      <ValueBadgeIcon icon={b.icon} className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-[var(--text)]">
                        {locale === 'en' && b.nameEn ? b.nameEn : b.name}
                      </p>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          {/* 赠予分值 */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[var(--text)]">
              {t('fieldPointsEach')} *
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {POINT_PRESETS.map((pts) => (
                <button
                  key={pts}
                  type="button"
                  onClick={() => setPointsEach(pts)}
                  className={`inline-flex h-9 items-center gap-1 rounded-xl px-3.5 text-xs font-semibold tabular-nums transition md:h-8 ${
                    pointsEach === pts
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-[var(--fill)] text-[var(--text-2)] kd-hover-fill hover:text-[var(--text)]'
                  }`}
                >
                  <Coins className="h-3.5 w-3.5" />
                  <span>+{pts}</span>
                </button>
              ))}
              <div className="w-24">
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={pointsEach}
                  onChange={(e) =>
                    setPointsEach(Math.max(1, Number(e.target.value) || 0))
                  }
                  placeholder={t('fieldCustomPoints')}
                  className="kd-input text-center tabular-nums"
                />
              </div>
            </div>
          </div>

          {/* 赞赏事迹 */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[var(--text)]">
              {t('fieldMessage')} *
            </label>
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={3}
              placeholder={t('messagePlaceholder')}
              className="kd-textarea"
            />
          </div>

          {/* 同步推送至文化群 */}
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5">
            <input
              type="checkbox"
              checked={syncToWall}
              onChange={(e) => setSyncToWall(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[var(--brand)]"
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-[var(--text)]">
                {t('fieldSyncWall')}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--text-3)]">
                {settings && settings.wallDialogId > 0
                  ? t('syncWallGroupConfigured', {
                      group:
                        settings.wallDialogName || `#${settings.wallDialogId}`,
                    })
                  : t('syncWallGroupNotSet')}
              </p>
            </div>
          </label>
        </div>

        {/* 底部扣额预览与提交 */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--separator)] px-5 py-3.5">
          <div className="min-w-0 text-xs">
            {exceeded ? (
              <span className="inline-flex items-center gap-1 font-medium text-[var(--danger-text)]">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{t('costExceeded', { remaining })}</span>
              </span>
            ) : (
              <span className="text-[var(--text-2)] tabular-nums">
                {t('costPreview', {
                  total: recipients.length > 0 ? totalCost : pointsEach,
                  remaining,
                  limit,
                })}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-9 items-center justify-center rounded-full bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--fill-button-hover)] md:h-8"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              disabled={
                submitting ||
                recipients.length === 0 ||
                !badgeId ||
                !message.trim() ||
                exceeded
              }
              onClick={() => void handleSubmit()}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground transition kd-hover-primary disabled:opacity-50 md:h-8"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{submitting ? t('sending') : t('sendSubmitBtn')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
