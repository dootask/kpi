import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Coins,
  Edit3,
  Gift,
  ImagePlus,
  Package,
  Plus,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react'
import {
  REWARD_ICON_OPTIONS,
  RewardCategoryBadge,
  RewardItemIcon,
} from '@/components/KudosBadges'
import { AppSelect } from '@/components/ui/AppSelect'
import {
  createRewardApi,
  deleteRewardApi,
  fetchRewardImageUrlApi,
  redeemRewardApi,
  updateRewardApi,
  uploadRewardImageApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { confirmAction, showToast } from '@/lib/dootask'
import { type MessageKey, useLocale } from '@/lib/i18n'
import type {
  RewardCategory,
  RewardItem,
  UserWalletSummary,
} from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

const CATEGORIES: Array<RewardCategory> = [
  'leave',
  'lifestyle',
  'gear',
  'experience',
  'swag',
  'learning',
]

interface RewardsMallViewProps {
  rewards: Array<RewardItem>
  wallet: UserWalletSummary | null
  isAdmin: boolean
  onGoLedger: () => void
  onChanged: () => void
}

function RewardCover({
  reward,
  cachedUrl,
  onImageUrlLoaded,
}: {
  reward: RewardItem
  cachedUrl?: string
  onImageUrlLoaded: (id: string, url: string) => void
}) {
  const [imgUrl, setImgUrl] = useState<string>(cachedUrl ?? '')
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
    if (cachedUrl) {
      setImgUrl(cachedUrl)
      return
    }
    if (!reward.hasImage) {
      setImgUrl('')
      return
    }
    let cancelled = false
    void fetchRewardImageUrlApi(reward.id)
      .then((res) => {
        if (!cancelled && res.url) {
          setImgUrl(res.url)
          onImageUrlLoaded(reward.id, res.url)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [reward.id, reward.hasImage, cachedUrl, onImageUrlLoaded])

  if (imgUrl && !failed) {
    return (
      <div className="relative h-32 w-full overflow-hidden rounded-xl bg-[var(--block-2)]">
        <img
          src={imgUrl}
          alt={reward.title}
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      </div>
    )
  }

  return (
    <div className="flex h-28 w-full items-center justify-center rounded-xl bg-[var(--block-2)]">
      <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
        <RewardItemIcon icon={reward.icon} className="h-7 w-7" />
      </span>
    </div>
  )
}

export function RewardsMallView({
  rewards,
  wallet,
  isAdmin,
  onGoLedger,
  onChanged,
}: RewardsMallViewProps) {
  const { t } = useLocale()
  const [catFilter, setCatFilter] = useState<RewardCategory | 'all'>('all')
  const [imageUrlMap, setImageUrlMap] = useState<Record<string, string>>({})

  // Redeem modal state + frozen snapshot for smooth exit animation
  const [redeemTarget, setRedeemTarget] = useState<RewardItem | null>(null)
  const frozenRedeemRef = useRef<RewardItem | null>(null)
  if (redeemTarget) frozenRedeemRef.current = redeemTarget
  const activeRedeem = redeemTarget ?? frozenRedeemRef.current
  const redeemPresence = useAnimatedPresence(Boolean(redeemTarget), 180)
  useBackLayer(Boolean(redeemTarget), () => setRedeemTarget(null))

  const [redeemQty, setRedeemQty] = useState(1)
  const [redeemNote, setRedeemNote] = useState('')
  const [redeeming, setRedeeming] = useState(false)

  // Admin editor modal state
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingReward, setEditingReward] = useState<RewardItem | null>(null)
  const editorPresence = useAnimatedPresence(editorOpen, 180)
  useBackLayer(editorOpen, () => setEditorOpen(false))

  const [formTitle, setFormTitle] = useState('')
  const [formDesc, setFormDesc] = useState('')
  const [formCat, setFormCat] = useState<RewardCategory>('lifestyle')
  const [formIcon, setFormIcon] = useState('gift')
  const [formCost, setFormCost] = useState(100)
  const [formStock, setFormStock] = useState(10)
  const [formActive, setFormActive] = useState(true)
  const [savingReward, setSavingReward] = useState(false)
  const [uploadingId, setUploadingId] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const uploadTargetIdRef = useRef<string | null>(null)

  const balance = wallet?.earnedBalance ?? 0

  const filteredRewards = rewards.filter(
    (r) => catFilter === 'all' || r.category === catFilter,
  )

  function openRedeem(item: RewardItem) {
    setRedeemQty(1)
    setRedeemNote('')
    setRedeemTarget(item)
  }

  function openEditor(item: RewardItem | null) {
    setEditingReward(item)
    if (item) {
      setFormTitle(item.title)
      setFormDesc(item.description)
      setFormCat(item.category)
      setFormIcon(item.icon)
      setFormCost(item.pointsCost)
      setFormStock(item.stock)
      setFormActive(item.isActive)
    } else {
      setFormTitle('')
      setFormDesc('')
      setFormCat('lifestyle')
      setFormIcon('gift')
      setFormCost(100)
      setFormStock(10)
      setFormActive(true)
    }
    setEditorOpen(true)
  }

  async function handleConfirmRedeem() {
    if (!redeemTarget) return
    setRedeeming(true)
    try {
      await redeemRewardApi(redeemTarget.id, {
        quantity: redeemQty,
        note: redeemNote.trim(),
      })
      void showToast('success', t('redeemSuccessToast'))
      setRedeemTarget(null)
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setRedeeming(false)
    }
  }

  async function handleSaveReward() {
    if (!formTitle.trim()) return
    setSavingReward(true)
    try {
      if (editingReward) {
        await updateRewardApi(editingReward.id, {
          title: formTitle.trim(),
          description: formDesc.trim(),
          category: formCat,
          icon: formIcon,
          pointsCost: formCost,
          stock: formStock,
          isActive: formActive,
        })
      } else {
        await createRewardApi({
          title: formTitle.trim(),
          description: formDesc.trim(),
          category: formCat,
          icon: formIcon,
          pointsCost: formCost,
          stock: formStock,
        })
      }
      void showToast('success', t('rewardSavedToast'))
      setEditorOpen(false)
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setSavingReward(false)
    }
  }

  async function handleDeleteReward(item: RewardItem) {
    const ok = await confirmAction({
      title: t('delete'),
      content: t('deleteRewardConfirm'),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteRewardApi(item.id)
      void showToast('success', t('rewardDeletedToast'))
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  function triggerUploadImage(rewardId: string) {
    uploadTargetIdRef.current = rewardId
    fileInputRef.current?.click()
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    const rid = uploadTargetIdRef.current
    if (!file || !rid) return
    setUploadingId(rid)
    try {
      const res = await uploadRewardImageApi(rid, file)
      setImageUrlMap((prev) => ({ ...prev, [rid]: res.imageUrl }))
      void showToast('success', t('imageUploadedToast'))
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setUploadingId(null)
    }
  }

  return (
    <div className="kd-safe-bottom -mx-4 flex-1 space-y-4 overflow-y-auto px-4 md:-mx-6 md:px-6">
      <input
        ref={fileInputRef}
        type="file"
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => void handleFileSelected(e)}
      />

      {/* 顶部余额横幅 + 分类筛选 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--block)] p-4">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
            <Coins className="h-5 w-5" />
          </span>
          <div>
            <p className="text-xs text-[var(--text-2)]">
              {t('mallBalanceBanner')}
            </p>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-bold tabular-nums text-[var(--text)]">
                {balance}
              </span>
              <span className="text-xs text-[var(--text-3)]">
                {t('ptsUnit')}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <AppSelect
            variant="pill"
            surface="card"
            value={catFilter}
            onValueChange={(v) => setCatFilter(v as RewardCategory | 'all')}
            options={[
              { value: 'all', label: t('mallCatAll') },
              ...CATEGORIES.map((c) => ({
                value: c,
                label: t(`cat_${c}` as MessageKey),
              })),
            ]}
          />

          <button
            type="button"
            onClick={onGoLedger}
            className="inline-flex h-10 shrink-0 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] transition kd-hover-fill hover:text-[var(--text)] md:h-8"
          >
            <span>{t('mallGoLedger')}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => openEditor(null)}
              className="inline-flex h-10 shrink-0 items-center gap-1 rounded-full bg-primary px-3 text-xs font-medium text-primary-foreground transition kd-hover-primary md:h-8"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('mallAddReward')}</span>
            </button>
          )}
        </div>
      </div>

      {/* 福利卡片网格 */}
      {filteredRewards.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] py-14 text-center">
          <Gift className="mb-2 h-8 w-8 text-[var(--text-4)]" />
          <p className="text-xs text-[var(--text-3)]">{t('noRedemptions')}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filteredRewards.map((item) => {
            const outOfStock = item.stock <= 0
            const insufficient = balance < item.pointsCost
            const canRedeem = item.isActive && !outOfStock && !insufficient

            return (
              <div
                key={item.id}
                className="flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4 transition kd-card-hover"
              >
                <div>
                  <RewardCover
                    reward={item}
                    cachedUrl={imageUrlMap[item.id]}
                    onImageUrlLoaded={(id, url) =>
                      setImageUrlMap((prev) => ({ ...prev, [id]: url }))
                    }
                  />

                  <div className="mt-3 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-bold text-[var(--text)]">
                        {item.title}
                      </h3>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <RewardCategoryBadge category={item.category} />
                        {!item.isActive && (
                          <span className="rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[10px] text-[var(--text-3)]">
                            Inactive
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="inline-flex h-[20px] shrink-0 items-center justify-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-bold leading-none tabular-nums text-[var(--primary-text)]">
                        <Coins className="h-3 w-3 shrink-0" />
                        <span>{item.pointsCost}</span>
                      </div>
                    </div>
                  </div>

                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[var(--text-2)]">
                    {item.description}
                  </p>
                </div>

                <div className="mt-4 space-y-2.5 border-t border-[var(--separator)] pt-3">
                  <div className="flex items-center justify-between text-[11px] tabular-nums text-[var(--text-3)]">
                    <span className="inline-flex items-center gap-1">
                      <Package className="h-3 w-3" />
                      <span>
                        {outOfStock
                          ? t('stockOut')
                          : t('stockLeft', { n: item.stock })}
                      </span>
                    </span>
                    <span>{t('redeemedTimes', { n: item.redeemedCount })}</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!canRedeem}
                      onClick={() => openRedeem(item)}
                      className={`inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition md:h-8 ${
                        canRedeem
                          ? 'bg-primary text-primary-foreground kd-hover-primary'
                          : 'bg-[var(--fill)] text-[var(--text-3)]'
                      }`}
                    >
                      <ShoppingBag className="h-3.5 w-3.5" />
                      <span>
                        {outOfStock
                          ? t('stockOut')
                          : insufficient
                            ? t('pointsInsufficient')
                            : t('redeemNow')}
                      </span>
                    </button>

                    {isAdmin && (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          disabled={uploadingId === item.id}
                          onClick={() => triggerUploadImage(item.id)}
                          title={t('uploadImage')}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--fill)] text-[var(--text-2)] transition kd-hover-fill hover:text-[var(--text)] md:h-8 md:w-8"
                        >
                          <ImagePlus className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditor(item)}
                          title={t('edit')}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--fill)] text-[var(--text-2)] transition kd-hover-fill hover:text-[var(--text)] md:h-8 md:w-8"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteReward(item)}
                          title={t('delete')}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--danger-soft)] text-[var(--danger-text)] transition hover:opacity-90 md:h-8 md:w-8"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* 兑换确认弹窗（退场冻结内容快照） */}
      {redeemPresence.rendered && activeRedeem && (
        <div
          data-state={redeemPresence.state}
          onClick={() => setRedeemTarget(null)}
          className="kd-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[var(--mask)] px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
        >
          <div
            role="dialog"
            aria-modal="true"
            data-state={redeemPresence.state}
            onClick={(e) => e.stopPropagation()}
            className="kd-modal-panel flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-[var(--overlay)] text-[var(--text)]"
            style={{ boxShadow: 'var(--overlay-shadow)' }}
          >
            <div className="flex shrink-0 items-center justify-between border-b border-[var(--separator)] px-5 py-4">
              <h3 className="text-sm font-bold">{t('redeemModalTitle')}</h3>
              <button
                type="button"
                onClick={() => setRedeemTarget(null)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] kd-hover-fill"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
              <div className="flex items-center gap-3 rounded-xl bg-[var(--block-2)] p-3">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
                  <RewardItemIcon icon={activeRedeem.icon} className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold">
                    {activeRedeem.title}
                  </p>
                  <p className="text-xs text-[var(--text-3)] tabular-nums">
                    {activeRedeem.pointsCost} {t('ptsUnit')} ·{' '}
                    {t('stockLeft', { n: activeRedeem.stock })}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold">
                    {t('redeemQty')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, activeRedeem.stock)}
                    value={redeemQty}
                    onChange={(e) =>
                      setRedeemQty(
                        Math.max(
                          1,
                          Math.min(
                            activeRedeem.stock,
                            Number(e.target.value) || 1,
                          ),
                        ),
                      )
                    }
                    className="kd-input tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold">
                    {t('redeemAfterBalance')}
                  </label>
                  <div className="flex h-10 items-center rounded-lg bg-[var(--fill-subtle)] px-3 text-xs font-bold tabular-nums md:h-8">
                    <span
                      className={
                        balance - activeRedeem.pointsCost * redeemQty < 0
                          ? 'text-[var(--danger-text)]'
                          : 'text-[var(--primary-text)]'
                      }
                    >
                      {balance - activeRedeem.pointsCost * redeemQty}{' '}
                      {t('ptsUnit')}
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold">
                  {t('redeemNoteLabel')}
                </label>
                <textarea
                  rows={2}
                  value={redeemNote}
                  onChange={(e) => setRedeemNote(e.target.value)}
                  placeholder={t('redeemNotePlaceholder')}
                  className="kd-textarea"
                />
              </div>
            </div>
            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-5 py-3.5">
              <button
                type="button"
                onClick={() => setRedeemTarget(null)}
                className="inline-flex h-9 items-center rounded-full bg-[var(--fill-button)] px-4 text-xs font-medium md:h-8"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                disabled={
                  redeeming ||
                  balance < activeRedeem.pointsCost * redeemQty ||
                  redeemQty > activeRedeem.stock
                }
                onClick={() => void handleConfirmRedeem()}
                className="inline-flex h-9 items-center rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground transition kd-hover-primary disabled:opacity-50 md:h-8"
              >
                {t('redeemConfirmBtn', {
                  pts: activeRedeem.pointsCost * redeemQty,
                })}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 管理员上架 / 编辑福利奖品弹窗 */}
      {editorPresence.rendered && (
        <div
          data-state={editorPresence.state}
          onClick={() => setEditorOpen(false)}
          className="kd-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[var(--mask)] px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
        >
          <div
            role="dialog"
            aria-modal="true"
            data-state={editorPresence.state}
            onClick={(e) => e.stopPropagation()}
            className="kd-modal-panel flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-[var(--overlay)] text-[var(--text)]"
            style={{ boxShadow: 'var(--overlay-shadow)' }}
          >
            <div className="flex items-center justify-between border-b border-[var(--separator)] px-5 py-4">
              <h3 className="text-sm font-bold">
                {editingReward
                  ? t('rewardModalEdit')
                  : t('rewardModalCreate')}
              </h3>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] kd-hover-fill"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold">
                  {t('rewardTitleLabel')} *
                </label>
                <input
                  type="text"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  className="kd-input"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold">
                    {t('rewardCategoryLabel')}
                  </label>
                  <AppSelect
                    value={formCat}
                    onValueChange={(v) => setFormCat(v as RewardCategory)}
                    options={CATEGORIES.map((c) => ({
                      value: c,
                      label: t(`cat_${c}` as MessageKey),
                    }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold">
                    {t('rewardIconLabel')}
                  </label>
                  <AppSelect
                    value={formIcon}
                    onValueChange={setFormIcon}
                    options={REWARD_ICON_OPTIONS}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold">
                    {t('rewardCostLabel')} *
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={formCost}
                    onChange={(e) =>
                      setFormCost(Math.max(1, Number(e.target.value) || 1))
                    }
                    className="kd-input tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold">
                    {t('rewardStockLabel')} *
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={formStock}
                    onChange={(e) =>
                      setFormStock(Math.max(0, Number(e.target.value) || 0))
                    }
                    className="kd-input tabular-nums"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold">
                  {t('rewardDescLabel')}
                </label>
                <textarea
                  rows={3}
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  className="kd-textarea"
                />
              </div>

              {editingReward && (
                <label className="flex cursor-pointer items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={formActive}
                    onChange={(e) => setFormActive(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand)]"
                  />
                  <span>{t('rewardActiveLabel')}</span>
                </label>
              )}
            </div>
            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-5 py-3.5">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="inline-flex h-9 items-center rounded-full bg-[var(--fill-button)] px-4 text-xs font-medium md:h-8"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                disabled={savingReward || !formTitle.trim()}
                onClick={() => void handleSaveReward()}
                className="inline-flex h-9 items-center rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground transition kd-hover-primary disabled:opacity-50 md:h-8"
              >
                {savingReward ? t('saving') : t('save')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
