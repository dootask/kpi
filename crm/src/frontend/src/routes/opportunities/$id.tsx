import { useEffect, useMemo, useRef, useState } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { api, ApiError } from '#/lib/api'
import type {
  Customer,
  FollowUp,
  Opportunity,
  OpportunityStage,
  TaskLink,
  UserLite,
} from '#/lib/types'
import { useOpportunityStageOptions } from '#/lib/use-options'
import { formatMoney, isOverdue } from '#/lib/format'
import { useUsers } from '#/lib/use-users'
import { confirmDialog } from '#/lib/dootask'
import { useDraft } from '#/lib/draft'
import { DetailSkeleton, DraftNotice, ErrorBar } from '#/components/ui/misc'
import { Button } from '#/components/ui/button.tsx'
import { Input } from '#/components/ui/input.tsx'
import { Textarea } from '#/components/ui/textarea.tsx'
import { Field } from '#/components/ui/form-field.tsx'
import { DatePicker } from '#/components/ui/date-picker.tsx'
import { Drawer } from '#/components/ui/drawer.tsx'
import { OwnerPicker } from '#/components/ui/owner-picker.tsx'
import { OppStatusBadge, ToneDot } from '#/components/ui/badge.tsx'
import type { Tone } from '#/components/ui/badge.tsx'
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '#/components/ui/card.tsx'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select.tsx'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog.tsx'
import { SubPageHeader } from '#/components/detail/breadcrumb-bar.tsx'
import { OwnerInlineEdit } from '#/components/detail/owner-field.tsx'
import { InlineDateEdit } from '#/components/detail/inline-date-field.tsx'
import { messageError, messageSuccess, messageWarning } from '#/lib/message'
import { FollowUpsSection } from '#/components/detail/follow-ups-section.tsx'
import type { FollowUpsHandle } from '#/components/detail/follow-ups-section.tsx'
import { TaskLinksSection } from '#/components/detail/task-links-section.tsx'

export const Route = createFileRoute('/opportunities/$id')({
  component: OpportunityDetailPage,
})

interface DetailData {
  opportunity: Opportunity
  customer: Customer
  follow_ups: Array<FollowUp>
  task_links: Array<TaskLink>
}

function OpportunityDetailPage() {
  const { id } = Route.useParams()
  const navigate = useNavigate()
  const [data, setData] = useState<DetailData | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const followRef = useRef<FollowUpsHandle>(null)

  async function reload() {
    setLoadError(null)
    try {
      const d = await api<DetailData>(`/opportunities/${id}`)
      setData(d)
    } catch (e) {
      setLoadError(e instanceof ApiError ? e.message : '加载失败')
    }
  }

  useEffect(() => {
    setData(null)
    reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const ownerIds = useMemo(() => {
    if (!data) return []
    return [
      data.opportunity.owner_id,
      ...data.follow_ups.map((f) => f.follow_by),
    ]
  }, [data])
  const userOf = useUsers(ownerIds)

  if (loadError || !data) {
    return (
      <div className="space-y-4">
        <SubPageHeader
          backTo="/opportunities"
          backLabel="返回商机列表"
          title="商机详情"
        />
        {loadError ? <ErrorBar message={loadError} /> : <DetailSkeleton />}
      </div>
    )
  }

  const { opportunity, customer } = data

  async function patch(json: Record<string, unknown>) {
    await api<Opportunity>(`/opportunities/${id}`, { method: 'PATCH', json })
    await reload()
  }

  // 快速修改：成功/失败都用统一消息提示，返回是否成功供调用方决定后续（如关闭弹窗）。
  async function quickPatch(
    json: Record<string, unknown>,
    okMsg: string,
  ): Promise<boolean> {
    try {
      await patch(json)
      messageSuccess(okMsg)
      return true
    } catch (e) {
      messageError(e instanceof ApiError ? e.message : '操作失败')
      return false
    }
  }

  async function remove() {
    const ok = await confirmDialog({
      title: '删除商机',
      content: `确定删除商机「${opportunity.title}」？此操作不可撤销。`,
      okText: '删除',
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api(`/opportunities/${id}`, { method: 'DELETE' })
      messageSuccess('商机已删除')
      navigate({ to: '/opportunities' })
    } catch (e) {
      messageError(e instanceof ApiError ? e.message : '删除失败')
    }
  }

  return (
    <div className="space-y-4">
      <SubPageHeader
        backTo="/opportunities"
        backLabel="返回商机列表"
        title={opportunity.title}
        badge={<OppStatusBadge status={opportunity.status} />}
        actions={
          <>
            <Button
              className="rounded-full px-4"
              onClick={() => followRef.current?.focusAdd()}
            >
              <Plus className="size-3.5" />
              添加跟进
            </Button>
            <EditOpportunityDialog
              opportunity={opportunity}
              onSaved={(json) => patch(json)}
            />
            <Button
              variant="soft-destructive"
              className="rounded-full px-3.5"
              onClick={remove}
            >
              <Trash2 className="size-3.5" />
              删除
            </Button>
          </>
        }
      />

      {/* 商机信息 */}
      <InfoCard
        opportunity={opportunity}
        customer={customer}
        userOf={userOf}
        onPatch={quickPatch}
      />

      {/* 赢单 / 输单 */}
      <StatusCard opportunity={opportunity} onPatch={quickPatch} />

      {/* 关联任务 */}
      <TaskLinksSection
        entityType="opportunity"
        entityId={Number(id)}
        entityName={opportunity.title}
        taskLinks={data.task_links}
        onChanged={reload}
      />

      {/* 跟进记录（最底部） */}
      <FollowUpsSection
        ref={followRef}
        customerId={customer.id}
        opportunityId={Number(id)}
        followUps={data.follow_ups}
        userOf={userOf}
        onChanged={reload}
      />
    </div>
  )
}

/* ---------- 商机信息 ---------- */

function InfoRow({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <div className="grid gap-1">
      <span className="text-xs font-medium text-[var(--text-3)]">{label}</span>
      <div className="min-w-0 text-sm text-foreground">{children}</div>
    </div>
  )
}

function InfoCard({
  opportunity,
  customer,
  userOf,
  onPatch,
}: {
  opportunity: Opportunity
  customer: Customer
  userOf: (id: number) => UserLite
  onPatch: (json: Record<string, unknown>, okMsg: string) => Promise<boolean>
}) {
  const [stageBusy, setStageBusy] = useState(false)
  const stageOptions = useOpportunityStageOptions()

  async function changeStage(stage: OpportunityStage) {
    setStageBusy(true)
    try {
      await onPatch({ stage }, '阶段已更新')
    } finally {
      setStageBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>商机信息</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          <InfoRow label="所属客户">
            <Link
              to="/customers/$id"
              params={{ id: String(customer.id) }}
              className="font-medium text-link hover:underline"
            >
              {customer.name}
            </Link>
          </InfoRow>
          <InfoRow label="阶段">
            <Select
              value={opportunity.stage}
              disabled={stageBusy}
              onValueChange={(v) => changeStage(v)}
            >
              <SelectTrigger size="sm" className="w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {stageOptions.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    <ToneDot tone={o.tone as Tone} />
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </InfoRow>
          <InfoRow label="负责人">
            <OwnerInlineEdit
              ownerId={opportunity.owner_id}
              userOf={userOf}
              onChange={async (oid) => {
                await onPatch({ owner_id: oid }, '负责人已更新')
              }}
            />
          </InfoRow>
          <InfoRow label="金额">{formatMoney(opportunity.amount)}</InfoRow>
          <InfoRow label="预计成交时间">
            <InlineDateEdit
              label="预计成交时间"
              value={opportunity.expected_close_at}
              onChange={async (next) => {
                await onPatch({ expected_close_at: next }, '预计成交时间已更新')
              }}
            />
          </InfoRow>
          <InfoRow label="下次跟进时间">
            <InlineDateEdit
              label="下次跟进时间"
              value={opportunity.next_follow_at}
              overdue={isOverdue(opportunity.next_follow_at)}
              onChange={async (next) => {
                await onPatch({ next_follow_at: next }, '下次跟进时间已更新')
              }}
            />
          </InfoRow>
        </div>
      </CardContent>
    </Card>
  )
}

interface OpportunityEditForm {
  title: string
  amount: string
  ownerId: number
  expectedCloseAt?: string
  nextFollowAt?: string
}

function opportunityEditForm(opportunity: Opportunity): OpportunityEditForm {
  return {
    title: opportunity.title,
    amount: opportunity.amount != null ? String(opportunity.amount) : '',
    ownerId: opportunity.owner_id,
    expectedCloseAt: opportunity.expected_close_at ?? undefined,
    nextFollowAt: opportunity.next_follow_at ?? undefined,
  }
}

function EditOpportunityDialog({
  opportunity,
  onSaved,
}: {
  opportunity: Opportunity
  onSaved: (json: Record<string, unknown>) => Promise<void>
}) {
  const pristine = opportunityEditForm(opportunity)
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(pristine)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const patch = (part: Partial<OpportunityEditForm>) =>
    setForm((f) => ({ ...f, ...part }))
  const { title, amount, ownerId } = form

  // 仅在打开时同步当前资料，关闭退场动画期间绝不清空状态
  useEffect(() => {
    if (!open) return
    setForm(pristine)
    setError(null)
    setBusy(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  const draft = useDraft(
    open ? `opportunity:edit:${opportunity.id}` : null,
    form,
    pristine,
    (saved) => setForm({ ...pristine, ...saved }),
  )

  async function submit() {
    if (!title.trim()) {
      setError('请填写标题')
      return
    }
    const amountNum = amount.trim() === '' ? null : Number(amount)
    if (amountNum !== null && !Number.isFinite(amountNum)) {
      setError('金额必须是数字')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onSaved({
        title: title.trim(),
        amount: amountNum,
        owner_id: ownerId > 0 ? ownerId : undefined,
        expected_close_at: form.expectedCloseAt ?? null,
        next_follow_at: form.nextFollowAt ?? null,
      })
      draft.discard()
      setOpen(false)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '保存失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button
        variant="outline"
        className="rounded-full px-3.5"
        onClick={() => setOpen(true)}
      >
        <Pencil className="size-3.5" />
        编辑
      </Button>
      <Drawer
        open={open}
        onOpenChange={setOpen}
        title="编辑商机"
        sizeClassName="md:max-w-lg"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              className="rounded-full px-4"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              取消
            </Button>
            <Button
              type="button"
              className="rounded-full px-5"
              onClick={submit}
              disabled={busy}
            >
              {busy ? '保存中…' : '保存修改'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {draft.restored && <DraftNotice onClear={() => setForm(pristine)} />}
          <Field label="标题 *">
            <Input
              value={title}
              onChange={(e) => patch({ title: e.target.value })}
            />
          </Field>
          <Field label="金额">
            <Input
              type="number"
              value={amount}
              onChange={(e) => patch({ amount: e.target.value })}
              placeholder="0"
            />
          </Field>
          <Field label="负责人">
            <OwnerPicker
              value={ownerId}
              onChange={(next) => {
                if (next != null && next > 0) patch({ ownerId: next })
              }}
              allowDefault={false}
            />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="预计成交时间">
              <DatePicker
                value={form.expectedCloseAt}
                onChange={(v) => patch({ expectedCloseAt: v })}
                placeholder="预计成交时间"
              />
            </Field>
            <Field label="下次跟进时间">
              <DatePicker
                value={form.nextFollowAt}
                onChange={(v) => patch({ nextFollowAt: v })}
                placeholder="下次跟进时间"
              />
            </Field>
          </div>
          {error && (
            <p className="text-sm text-[var(--danger-text)]">{error}</p>
          )}
        </div>
      </Drawer>
    </>
  )
}

/* ---------- 赢单 / 输单 ---------- */

function StatusCard({
  opportunity,
  onPatch,
}: {
  opportunity: Opportunity
  onPatch: (json: Record<string, unknown>, okMsg: string) => Promise<boolean>
}) {
  const [busy, setBusy] = useState(false)
  const [lostOpen, setLostOpen] = useState(false)
  const [lostReason, setLostReason] = useState('')
  const lostDraft = useDraft(
    lostOpen ? `lost:${opportunity.id}` : null,
    lostReason,
    '',
    setLostReason,
  )

  async function run(json: Record<string, unknown>, okMsg: string) {
    setBusy(true)
    try {
      await onPatch(json, okMsg)
    } finally {
      setBusy(false)
    }
  }

  async function submitLost() {
    if (!lostReason.trim()) {
      messageWarning('请填写输单原因')
      return
    }
    setBusy(true)
    try {
      const ok = await onPatch(
        { status: 'lost', lost_reason: lostReason.trim() },
        '已标记输单',
      )
      if (ok) {
        lostDraft.discard()
        setLostOpen(false)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>赢单 / 输单</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <OppStatusBadge status={opportunity.status} />

        {opportunity.status === 'open' ? (
          <div className="flex flex-wrap gap-2">
            <Button
              className="rounded-full px-4"
              disabled={busy}
              onClick={() => run({ status: 'won' }, '已标记赢单')}
            >
              标记赢单
            </Button>
            <Button
              variant="soft-destructive"
              className="rounded-full px-4"
              disabled={busy}
              onClick={() => {
                setLostReason('')
                setLostOpen(true)
              }}
            >
              标记输单
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-[var(--text-2)]">
              {opportunity.status === 'won'
                ? '该商机已赢单。'
                : '该商机已输单。'}
            </p>
            {opportunity.status === 'lost' && (
              <div className="rounded-xl bg-[var(--fill)] px-3.5 py-2.5 text-sm">
                <span className="text-[var(--text-3)]">输单原因：</span>
                {opportunity.lost_reason || '—'}
              </div>
            )}
            <Button
              variant="outline"
              className="rounded-full px-4"
              disabled={busy}
              onClick={() =>
                run({ status: 'open', lost_reason: null }, '已重新打开')
              }
            >
              重新打开
            </Button>
          </div>
        )}
      </CardContent>

      <Dialog open={lostOpen} onOpenChange={setLostOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>标记输单</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {lostDraft.restored && (
              <DraftNotice onClear={() => setLostReason('')} />
            )}
            <Field label="输单原因">
              <Textarea
                value={lostReason}
                onChange={(e) => setLostReason(e.target.value)}
                placeholder="请填写输单原因"
              />
            </Field>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              className="rounded-full px-4"
              disabled={busy}
              onClick={() => setLostOpen(false)}
            >
              取消
            </Button>
            <Button
              variant="destructive"
              className="rounded-full px-5"
              onClick={submitLost}
              disabled={busy}
            >
              {busy ? '提交中…' : '确认输单'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
