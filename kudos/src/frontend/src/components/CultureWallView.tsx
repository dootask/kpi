import { useState } from 'react'
import {
  ArrowRight,
  Award,
  BellOff,
  Coins,
  FileSpreadsheet,
  Gift,
  Heart,
  MessageSquare,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Zap,
} from 'lucide-react'
import {
  ReactionIcon,
  UserAvatar,
  UserChip,
  ValueBadgePill,
  formatRelativeTime,
} from '@/components/KudosBadges'
import { AppSelect } from '@/components/ui/AppSelect'
import { commentKudosApi, reactKudosApi } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { type MessageKey, useLocale } from '@/lib/i18n'
import type {
  AuthUser,
  KudosPost,
  ReactionType,
  UserWalletSummary,
  ValueBadge,
} from '@/lib/types'

interface CultureWallViewProps {
  currentUser: AuthUser | null
  wallet: UserWalletSummary | null
  badges: Array<ValueBadge>
  posts: Array<KudosPost>
  loading: boolean
  badgeFilter: string
  keyword: string
  mineOnly: boolean
  onBadgeFilterChange: (val: string) => void
  onKeywordChange: (val: string) => void
  onMineOnlyChange: (val: boolean) => void
  onResetFilters: () => void
  onPostUpdated: (post: KudosPost, nextWallet?: UserWalletSummary) => void
  onOpenSendModal: () => void
  onGoMall: () => void
  onGoLedger: () => void
  onMarkSeen: () => void
  canExport?: boolean
  exporting?: boolean
  onExportExcel?: () => void
}

const REACTION_TYPES: Array<ReactionType> = ['applause', 'salute', 'cheer']

export function CultureWallView({
  currentUser,
  wallet,
  badges,
  posts,
  loading,
  badgeFilter,
  keyword,
  mineOnly,
  onBadgeFilterChange,
  onKeywordChange,
  onMineOnlyChange,
  onResetFilters,
  onPostUpdated,
  onOpenSendModal,
  onGoMall,
  onGoLedger,
  onMarkSeen,
  canExport = false,
  exporting = false,
  onExportExcel,
}: CultureWallViewProps) {
  const { locale, t } = useLocale()
  const [expandedComments, setExpandedComments] = useState<
    Record<string, boolean>
  >({})
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({})
  const [busyPostId, setBusyPostId] = useState<string | null>(null)
  const [submittingCmtId, setSubmittingCmtId] = useState<string | null>(null)

  const hasActiveFilters =
    badgeFilter !== 'all' || keyword.trim() !== '' || mineOnly

  const allowanceLimit = wallet?.monthlyLimit ?? 100
  const allowanceRemaining = wallet?.monthlyRemaining ?? allowanceLimit
  const allowancePct =
    allowanceLimit > 0
      ? Math.min(100, Math.round((allowanceRemaining / allowanceLimit) * 100))
      : 0

  async function handleReaction(
    post: KudosPost,
    type: ReactionType,
    addBonus = false,
  ) {
    if (busyPostId === post.id) return
    setBusyPostId(post.id)
    try {
      const res = await reactKudosApi(post.id, {
        reactionType: type,
        addBonus,
      })
      onPostUpdated(res.post, res.wallet)
      if (res.awardedBonus > 0) {
        void showToast(
          'success',
          t('addBonusSuccess', { n: res.awardedBonus }),
        )
      }
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusyPostId(null)
    }
  }

  async function handleAddComment(postId: string) {
    const content = (commentDrafts[postId] ?? '').trim()
    if (!content || submittingCmtId === postId) return
    setSubmittingCmtId(postId)
    try {
      const res = await commentKudosApi(postId, content)
      setCommentDrafts((prev) => ({ ...prev, [postId]: '' }))
      if (res.post) {
        onPostUpdated(res.post)
      }
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setSubmittingCmtId(null)
    }
  }

  return (
    <div className="kd-safe-bottom -mx-4 flex-1 space-y-4 overflow-y-auto px-4 md:-mx-6 md:px-6">
      {/* 4 KPI 指标卡 */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <button
          type="button"
          onClick={onOpenSendModal}
          className="group flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 text-left transition kd-card-hover"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-2)]">
              {t('kpiMonthlyAllowance')}
            </span>
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--primary-soft)] text-[var(--primary-text)]">
              <Sparkles className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold tabular-nums text-[var(--primary-text)]">
              {allowanceRemaining}
            </span>
            <span className="text-xs tabular-nums text-[var(--text-3)]">
              / {allowanceLimit}
            </span>
          </div>
          <div className="mt-2 space-y-1">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
              <div
                className="h-full rounded-full bg-[var(--brand)] transition-all duration-300"
                style={{ width: `${allowancePct}%` }}
              />
            </div>
            <p className="truncate text-[11px] text-[var(--text-3)]">
              {t('kpiMonthlyResetHint')}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={onGoMall}
          className="group flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 text-left transition kd-card-hover"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-2)]">
              {t('kpiEarnedBalance')}
            </span>
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--warning-soft)] text-[var(--warning-text)]">
              <Coins className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold tabular-nums text-[var(--text)]">
              {wallet?.earnedBalance ?? 0}
            </span>
            <span className="text-xs text-[var(--text-3)]">{t('ptsUnit')}</span>
          </div>
          <p className="mt-2 truncate text-[11px] text-[var(--text-3)]">
            {t('kpiEarnedHint')}
          </p>
        </button>

        <div className="flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 text-left">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-2)]">
              {t('kpiTeamMonth')}
            </span>
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--info-soft)] text-[var(--info-text)]">
              <Award className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold tabular-nums text-[var(--text)]">
              {wallet?.teamMonthKudos ?? 0}
            </span>
            <span className="text-xs text-[var(--text-3)]">
              · {wallet?.teamMonthPoints ?? 0} {t('kpiTeamPointsUnit')}
            </span>
          </div>
          <p className="mt-2 truncate text-[11px] text-[var(--text-3)]">
            {wallet?.yearMonth ?? ''}
          </p>
        </div>

        <button
          type="button"
          onClick={onGoLedger}
          className="group flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 text-left transition kd-card-hover"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-2)]">
              {t('kpiPendingRedeem')}
            </span>
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--purple-soft)] text-[var(--purple-text)]">
              <Gift className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span
              className={`text-2xl font-bold tabular-nums ${
                (wallet?.pendingRedemptions ?? 0) > 0
                  ? 'text-[var(--warning-text)]'
                  : 'text-[var(--text)]'
              }`}
            >
              {wallet?.pendingRedemptions ?? 0}
            </span>
          </div>
          <p className="mt-2 truncate text-[11px] text-[var(--text-3)]">
            {currentUser?.isAdmin
              ? t('kpiPendingHintAdmin')
              : t('kpiPendingHintUser')}
          </p>
        </button>
      </div>

      {/* 筛选工具栏：AppSelect 严禁定宽包裹，自适应 max-w-[180px] + gap-2 */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1 md:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
          <input
            type="text"
            value={keyword}
            onChange={(e) => onKeywordChange(e.target.value)}
            placeholder={t('searchWallPlaceholder')}
            className="kd-input with-icon"
          />
        </div>

        <AppSelect
          variant="pill"
          value={badgeFilter}
          onValueChange={onBadgeFilterChange}
          options={[
            { value: 'all', label: t('allBadges') },
            ...badges.map((b) => ({
              value: b.id,
              label: locale === 'en' && b.nameEn ? b.nameEn : b.name,
            })),
          ]}
        />

        <button
          type="button"
          onClick={() => onMineOnlyChange(!mineOnly)}
          className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap transition md:h-8 ${
            mineOnly
              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
              : 'bg-[var(--block)] text-[var(--text-2)] kd-hover-block hover:text-[var(--text)]'
          }`}
        >
          <Heart className="h-3.5 w-3.5" />
          <span>{t('mineOnly')}</span>
        </button>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={onResetFilters}
            className="inline-flex h-10 shrink-0 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs font-medium whitespace-nowrap text-[var(--text-2)] transition kd-hover-fill hover:text-[var(--text)] md:h-8"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{t('resetFilters')}</span>
          </button>
        )}

        {(wallet?.unseenKudos ?? 0) > 0 && (
          <button
            type="button"
            onClick={onMarkSeen}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-[var(--warning-soft)] px-3 text-xs font-medium whitespace-nowrap text-[var(--warning-text)] transition hover:opacity-90 md:h-8"
          >
            <BellOff className="h-3.5 w-3.5" />
            <span>
              {t('markSeenBtn')} ({wallet?.unseenKudos})
            </span>
          </button>
        )}

        {canExport && onExportExcel && (
          <button
            type="button"
            disabled={exporting}
            onClick={onExportExcel}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium whitespace-nowrap text-[var(--text)] transition kd-hover-block disabled:opacity-50 sm:hidden"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[var(--primary-text)]" />
            <span>{exporting ? t('exporting') : t('exportExcel')}</span>
          </button>
        )}
      </div>

      {/* 文化动态墙卡片流 */}
      {loading ? (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="h-44 animate-pulse rounded-2xl bg-[var(--block)]" />
          <div className="h-44 animate-pulse rounded-2xl bg-[var(--block)]" />
          <div className="h-44 animate-pulse rounded-2xl bg-[var(--block)]" />
          <div className="h-44 animate-pulse rounded-2xl bg-[var(--block)]" />
        </div>
      ) : posts.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
          <span className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
            <Award className="h-6 w-6" />
          </span>
          <p className="text-sm font-semibold text-[var(--text)]">
            {t('emptyWallTitle')}
          </p>
          <p className="mt-1 max-w-sm text-xs text-[var(--text-3)]">
            {t('emptyWallDesc')}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          {posts.map((post) => {
            const isCommentsOpen =
              expandedComments[post.id] ?? post.comments.length > 0
            const myId = currentUser?.userid ?? 0
            const isRecipient = post.recipients.some((r) => r.userid === myId)
            const myBonusGiven = post.reactions.some(
              (rx) => rx.userid === myId && rx.bonusPoints > 0,
            )
            const bonusCost = 5 * Math.max(1, post.recipients.length)
            const canBoost =
              !isRecipient &&
              !myBonusGiven &&
              allowanceRemaining >= bonusCost &&
              busyPostId !== post.id

            return (
              <article
                key={post.id}
                className="flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4 transition kd-card-hover"
              >
                <div>
                  {/* 顶部：发起人 -> 接收人 & 时间 */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <UserChip
                        userid={post.senderId}
                        name={post.senderName}
                        avatar={post.senderAvatar}
                        size="sm"
                      />
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-4)]" />
                      <div className="flex flex-wrap items-center gap-1">
                        {post.recipients.map((rec) => (
                          <UserChip
                            key={rec.userid}
                            userid={rec.userid}
                            name={rec.nickname}
                            avatar={rec.avatar}
                            size="sm"
                          />
                        ))}
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] text-[var(--text-3)]">
                      {formatRelativeTime(post.createdAt, locale)}
                    </span>
                  </div>

                  {/* 中部：价值观徽章 + 积分标签 */}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <ValueBadgePill
                      name={post.badgeName}
                      nameEn={post.badgeNameEn}
                      icon={post.badgeIcon}
                      color={post.badgeColor}
                    />
                    <span className="inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-semibold tabular-nums text-[var(--primary-text)]">
                      <Coins className="h-3 w-3 shrink-0" />
                      <span>
                        +{post.pointsEach} {t('ptsUnit')}
                        {post.recipientCount > 1 ? ` · ${t('eachPts')}` : ''}
                      </span>
                    </span>
                    {post.bonusPointsTotal > 0 && (
                      <span className="inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--warning-soft)] px-2.5 text-xs font-medium tabular-nums text-[var(--warning-text)]">
                        <Zap className="h-3 w-3 shrink-0" />
                        <span>
                          {t('bonusAdded')} +{post.bonusPointsTotal}
                        </span>
                      </span>
                    )}
                  </div>

                  {/* 赞赏事迹正文 */}
                  <p className="mt-3 whitespace-pre-wrap text-[13.5px] leading-relaxed text-[var(--text)]">
                    {post.message}
                  </p>
                </div>

                {/* 底部互动栏：Lucide 图标反应 + +5 加赞 + 留言折叠 */}
                <div className="mt-4 border-t border-[var(--separator)] pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {REACTION_TYPES.map((rtype) => {
                        const list = post.reactions.filter(
                          (rx) => rx.reactionType === rtype,
                        )
                        const mine = list.some((rx) => rx.userid === myId)
                        return (
                          <button
                            key={rtype}
                            type="button"
                            disabled={busyPostId === post.id}
                            onClick={() => void handleReaction(post, rtype, false)}
                            className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium transition ${
                              mine
                                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                : 'bg-[var(--fill-subtle)] text-[var(--text-2)] kd-hover-fill hover:text-[var(--text)]'
                            }`}
                          >
                            <ReactionIcon type={rtype} className="h-3.5 w-3.5" />
                            <span>
                              {t(`reaction_${rtype}` as MessageKey)}
                            </span>
                            {list.length > 0 && (
                              <span className="tabular-nums">{list.length}</span>
                            )}
                          </button>
                        )
                      })}

                      {!isRecipient && (
                        <button
                          type="button"
                          disabled={!canBoost}
                          title={t('addBonusTooltip')}
                          onClick={() =>
                            void handleReaction(post, 'salute', true)
                          }
                          className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-semibold transition ${
                            myBonusGiven
                              ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                              : canBoost
                                ? 'bg-[var(--warning-soft)] text-[var(--warning-text)] hover:opacity-90'
                                : 'bg-[var(--fill-subtle)] text-[var(--text-4)] opacity-60'
                          }`}
                        >
                          <Zap className="h-3 w-3" />
                          <span>{t('addBonusBtn')}</span>
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedComments((prev) => ({
                          ...prev,
                          [post.id]: !isCommentsOpen,
                        }))
                      }
                      className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-xs font-medium text-[var(--text-2)] transition kd-hover-fill hover:text-[var(--text)]"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      <span className="tabular-nums">
                        {post.comments.length}
                      </span>
                    </button>
                  </div>

                  {/* 祝福留言区 */}
                  {isCommentsOpen && (
                    <div className="mt-3 space-y-2 rounded-xl bg-[var(--block-2)] p-2.5">
                      {post.comments.length === 0 ? (
                        <p className="px-1 py-0.5 text-[11px] text-[var(--text-3)]">
                          {t('commentEmpty')}
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {post.comments.map((cmt) => (
                            <div
                              key={cmt.id}
                              className="flex items-start gap-2 text-xs"
                            >
                              <UserAvatar
                                userid={cmt.userid}
                                name={cmt.nickname}
                                avatar={cmt.avatar}
                                size="xs"
                              />
                              <div className="min-w-0 flex-1">
                                <span className="font-medium text-[var(--text)]">
                                  {cmt.nickname}
                                </span>
                                <span className="mx-1.5 text-[var(--text-3)]">
                                  {cmt.content}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex items-center gap-1.5 pt-1">
                        <input
                          type="text"
                          value={commentDrafts[post.id] ?? ''}
                          onChange={(e) =>
                            setCommentDrafts((prev) => ({
                              ...prev,
                              [post.id]: e.target.value,
                            }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                              e.preventDefault()
                              void handleAddComment(post.id)
                            }
                          }}
                          placeholder={t('commentPlaceholder')}
                          className="kd-input !h-8 !text-xs"
                        />
                        <button
                          type="button"
                          disabled={
                            !(commentDrafts[post.id] ?? '').trim() ||
                            submittingCmtId === post.id
                          }
                          onClick={() => void handleAddComment(post.id)}
                          className="inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg bg-primary px-2.5 text-xs font-medium text-primary-foreground transition kd-hover-primary disabled:opacity-50"
                        >
                          <Send className="h-3 w-3" />
                          <span>{t('commentSend')}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
