import { useEffect, useMemo, useState } from 'react'
import {
  AlertOctagon,
  CheckCircle2,
  Copy,
  Send,
  ShieldCheck,
  Store as StoreIcon,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { PlanogramShelfView } from '@/components/PlanogramShelfView'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/host'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type {
  DisplayItem,
  PlanPlacement,
  PlanVersion,
  Store,
} from '@/lib/types'

interface PlanEditorDrawerProps {
  open: boolean
  planId: string | null
  stores: Store[]
  items: DisplayItem[]
  onClose: () => void
  onChanged: () => void
}

export default function PlanEditorDrawer({
  open,
  planId,
  stores,
  items,
  onClose,
  onChanged,
}: PlanEditorDrawerProps) {
  const { t } = useI18n()
  const [plan, setPlan] = useState<PlanVersion | null>(null)
  const [placements, setPlacements] = useState<PlanPlacement[]>([])
  const [selectedSlot, setSelectedSlot] = useState('')
  const [busy, setBusy] = useState(false)

  // Assignment sub-section state
  const [assignStoreId, setAssignStoreId] = useState('')
  const [assignFixtureId, setAssignFixtureId] = useState('')
  const [fromDate, setFromDate] = useState('2027-07-01')
  const [toDate, setToDate] = useState('2027-09-30')
  const [previewConflict, setPreviewConflict] = useState<string | null>(null)

  const displayPlan = useFrozenSnapshot(plan, open)

  const itemsMap = useMemo(() => {
    const m: Record<string, DisplayItem> = {}
    for (const it of items) m[it.id] = it
    return m
  }, [items])

  const loadPlan = async (id: string) => {
    try {
      const pv = await api.getPlanVersion(id)
      setPlan(pv)
      setPlacements(pv.placements || [])
      const firstSlot = pv.fixture?.shelves?.[0]?.slots?.[0]?.slot_key || ''
      setSelectedSlot((prev) => prev || firstSlot)
    } catch (e) {
      void showToast('error', (e as Error).message)
    }
  }

  useEffect(() => {
    if (open && planId) {
      setPreviewConflict(null)
      void loadPlan(planId)
    }
  }, [open, planId])

  useEffect(() => {
    if (stores.length > 0 && !assignStoreId) {
      setAssignStoreId(stores[0].id)
      setAssignFixtureId(stores[0].fixtures?.[0]?.id || '')
    }
  }, [stores, assignStoreId])

  const activePlacement = placements.find((p) => p.slot_key === selectedSlot)
  const isDraft = displayPlan?.status === 'draft'

  const upsertPlacement = (patch: Partial<PlanPlacement>) => {
    if (!selectedSlot) return
    setPlacements((prev) => {
      const idx = prev.findIndex((p) => p.slot_key === selectedSlot)
      if (idx >= 0) {
        const next = [...prev]
        const updated = { ...next[idx], ...patch }
        if (patch.item_id) updated.item = itemsMap[patch.item_id]
        next[idx] = updated
        return next
      }
      const fallbackItem = items[0]
      const newItem = itemsMap[patch.item_id || fallbackItem?.id || '']
      return [
        ...prev,
        {
          slot_key: selectedSlot,
          shelf_level: 1,
          item_id: patch.item_id || fallbackItem?.id || '',
          item: newItem,
          orientation: patch.orientation || 'front',
          facings: patch.facings ?? 6,
          gap_mm: patch.gap_mm ?? 0,
          target_quantity: patch.target_quantity ?? 24,
          required: patch.required ?? true,
          forbidden_adjacent_tags: [],
        },
      ]
    })
  }

  const adjustFacings = (slotKey: string, delta: number) => {
    setPlacements((prev) =>
      prev.map((p) =>
        p.slot_key === slotKey
          ? { ...p, facings: Math.max(1, p.facings + delta) }
          : p,
      ),
    )
  }

  const handleSave = async () => {
    if (!plan) return
    setBusy(true)
    try {
      const updated = await api.savePlacements(plan.id, plan.version, placements)
      setPlan(updated)
      setPlacements(updated.placements || [])
      void showToast('success', '槽位排面草稿已保存并完成容量校验')
      onChanged()
    } catch (e) {
      void showToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleLifecycle = async (
    action: 'submit' | 'approve' | 'return' | 'publish' | 'withdraw' | 'clone',
  ) => {
    if (!plan) return
    if (action === 'withdraw') {
      const ok = await confirmAction({
        title: t('withdrawPlan'),
        content: `确认紧急撤回 ${plan.code} v${plan.version_no}？将立即暂停该版本下所有运行中的巡店任务并保留门店草稿。`,
        okType: 'danger',
      })
      if (!ok) return
    } else if (action === 'publish') {
      const ok = await confirmAction({
        title: t('publishPlan'),
        content: `冻结并发布 ${plan.code} v${plan.version_no} 为生效版本？常规发布不会改动已在执行中的旧版巡店任务。`,
        okType: 'primary',
      })
      if (!ok) return
    }

    setBusy(true)
    try {
      if (action === 'submit') {
        const updated = await api.submitPlan(plan.id, plan.version)
        setPlan(updated)
        void showToast('success', '已提交审核')
      } else if (action === 'approve' || action === 'return') {
        const updated = await api.reviewPlan(plan.id, action, plan.version)
        setPlan(updated)
        void showToast('success', action === 'approve' ? '审核已通过' : '已退回草稿')
      } else if (action === 'publish') {
        const updated = await api.publishPlan(plan.id, plan.version)
        setPlan(updated)
        void showToast('success', '陈列方案已冻结发布生效')
      } else if (action === 'withdraw') {
        const res = await api.withdrawPlan(
          plan.id,
          plan.version,
          '总部陈列紧急调整撤回',
        )
        setPlan(res.plan_version)
        void showToast(
          'warning',
          `方案已撤回，已暂停 ${res.paused_visits} 个受影响巡店任务`,
        )
      } else if (action === 'clone') {
        const cloned = await api.createPlan({
          code: plan.code,
          name: `${plan.name}（修订版）`,
          store_type: plan.store_type,
          fixture_template_id: plan.fixture_template_id,
          base_version_id: plan.id,
        })
        setPlan(cloned)
        setPlacements(cloned.placements || [])
        void showToast('success', `已复制创建 v${cloned.version_no} 草稿`)
      }
      onChanged()
    } catch (e) {
      void showToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handlePreviewAndAssign = async (commit: boolean) => {
    if (!plan || !assignStoreId || !assignFixtureId) return
    setBusy(true)
    try {
      const payload = {
        plan_version_id: plan.id,
        from_at: `${fromDate}T00:00:00Z`,
        to_at: `${toDate}T23:59:59Z`,
        create_visits: true,
        targets: [{ store_id: assignStoreId, fixture_id: assignFixtureId }],
      }
      if (!commit) {
        const prev = await api.previewAssignments(payload)
        if (prev.conflict_count > 0) {
          setPreviewConflict(prev.items[0]?.conflict || '生效窗口重叠冲突')
          void showToast('warning', prev.items[0]?.conflict || '存在窗口重叠冲突')
        } else {
          setPreviewConflict(null)
          void showToast('success', '窗口无重叠冲突，可正式分配门店并生成巡店任务')
        }
      } else {
        const ok = await confirmAction({
          title: t('assignStores'),
          content: `确认将 ${plan.code} v${plan.version_no} 分配至所选门店货架（${fromDate} ~ ${toDate}）并同步创建巡店任务？`,
        })
        if (!ok) return
        await api.assignStores(payload)
        setPreviewConflict(null)
        void showToast('success', '已完成门店分配并生成巡店任务')
        onChanged()
      }
    } catch (e) {
      setPreviewConflict((e as Error).message)
      void showToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const selectedAssignStore = stores.find((s) => s.id === assignStoreId)

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={
        displayPlan
          ? `${displayPlan.code} · ${displayPlan.name} (v${displayPlan.version_no})`
          : t('tabPlans')
      }
      subtitle={
        displayPlan
          ? `${displayPlan.store_type} · ${displayPlan.dimension_verified ? t('dimensionVerified') : t('dimensionUnverified')}`
          : undefined
      }
      widthClass="md:max-w-[800px]"
      footer={
        displayPlan ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {displayPlan.allowed_actions.includes('withdraw') ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleLifecycle('withdraw')}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] disabled:opacity-50"
                >
                  <AlertOctagon className="h-3.5 w-3.5" />
                  <span>{t('withdrawPlan')}</span>
                </button>
              ) : null}
              {displayPlan.allowed_actions.includes('clone_version') ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleLifecycle('clone')}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] pg-hover-fill"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>{t('cloneVersion')}</span>
                </button>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isDraft ? (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSave}
                    className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] pg-hover-fill"
                  >
                    <span>{t('saveDraft')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleLifecycle('submit')}
                    className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white pg-hover-primary disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{t('submitReview')}</span>
                  </button>
                </>
              ) : null}
              {displayPlan.allowed_actions.includes('approve') ? (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleLifecycle('return')}
                    className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] pg-hover-fill"
                  >
                    <span>{t('returnPlan')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleLifecycle('approve')}
                    className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white pg-hover-primary"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>{t('approvePlan')}</span>
                  </button>
                </>
              ) : null}
              {displayPlan.allowed_actions.includes('publish') ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleLifecycle('publish')}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white pg-hover-primary"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{t('publishPlan')}</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : undefined
      }
    >
      {displayPlan ? (
        <div className="space-y-5">
          <PlanogramShelfView
            fixture={displayPlan.fixture}
            placements={placements}
            itemsMap={itemsMap}
            selectedSlotKey={selectedSlot}
            onSelectSlot={setSelectedSlot}
            onAdjustFacings={isDraft ? adjustFacings : undefined}
            validation={displayPlan.validation}
            editable={isDraft}
          />

          {/* Selected slot properties */}
          {selectedSlot ? (
            <div className="space-y-3 border-t border-[var(--separator)] pt-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text)]">
                  槽位配置：{selectedSlot}
                </span>
                {!isDraft ? (
                  <span className="text-[11px] text-[var(--text-3)]">
                    当前状态为只读（复制新版后可编辑）
                  </span>
                ) : null}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    陈列商品
                  </label>
                  <AppSelect
                    disabled={!isDraft}
                    value={activePlacement?.item_id || ''}
                    onValueChange={(v) => upsertPlacement({ item_id: v })}
                    placeholder="选择商品"
                    options={items.map((it) => ({
                      value: it.id,
                      label: `${it.external_key} · ${it.name} (${it.dimension_status === 'verified' ? `${it.width_mm}mm` : '未校验'})`,
                    }))}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('facings')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    disabled={!isDraft}
                    className="pg-input"
                    value={activePlacement?.facings ?? 1}
                    onChange={(e) =>
                      upsertPlacement({
                        facings: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('orientation')}
                  </label>
                  <AppSelect
                    disabled={!isDraft}
                    value={activePlacement?.orientation || 'front'}
                    onValueChange={(v) =>
                      upsertPlacement({
                        orientation: v as 'front' | 'side' | 'rotated',
                      })
                    }
                    options={[
                      { value: 'front', label: t('orientFront') },
                      { value: 'side', label: t('orientSide') },
                      { value: 'rotated', label: t('orientRotated') },
                    ]}
                  />
                </div>
              </div>
            </div>
          ) : null}

          {/* Store Assignment section when active */}
          {displayPlan.status === 'active' ? (
            <div className="space-y-3 border-t border-[var(--separator)] pt-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                <StoreIcon className="h-4 w-4 text-[var(--primary-text)]" />
                <span>{t('assignStores')}（同店同货架防重叠事务校验）</span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    目标门店
                  </label>
                  <AppSelect
                    value={assignStoreId}
                    onValueChange={(v) => {
                      setAssignStoreId(v)
                      const st = stores.find((s) => s.id === v)
                      setAssignFixtureId(st?.fixtures?.[0]?.id || '')
                    }}
                    options={stores.map((s) => ({
                      value: s.id,
                      label: `${s.code} · ${s.name}`,
                    }))}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    目标货架
                  </label>
                  <AppSelect
                    value={assignFixtureId}
                    onValueChange={setAssignFixtureId}
                    options={(selectedAssignStore?.fixtures || []).map((f) => ({
                      value: f.id,
                      label: `${f.code} · ${f.name} (${f.width_mm}mm)`,
                    }))}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    生效开始日期
                  </label>
                  <input
                    type="date"
                    className="pg-input"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    生效结束日期
                  </label>
                  <input
                    type="date"
                    className="pg-input"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                  />
                </div>
              </div>
              {previewConflict ? (
                <div className="rounded-xl bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger-text)]">
                  {previewConflict}
                </div>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handlePreviewAndAssign(false)}
                  className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] pg-hover-fill"
                >
                  预检冲突
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handlePreviewAndAssign(true)}
                  className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white pg-hover-primary"
                >
                  确认分配并创建巡店任务
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </Drawer>
  )
}
