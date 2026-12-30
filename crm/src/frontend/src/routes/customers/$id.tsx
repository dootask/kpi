import { useEffect, useRef, useState } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { api, ApiError } from '#/lib/api'
import type {
  Contact,
  Customer,
  CustomerStatus,
  FollowUp,
  UserLite,
  Opportunity,
  OpportunityStage,
  TaskLink,
} from '#/lib/types'
import {
  useCustomerStatusOptions,
  useOpportunityStageOptions,
} from '#/lib/use-options'
import { formatDateTime, formatMoney, isOverdue } from '#/lib/format'
import { useUsers } from '#/lib/use-users'
import { confirmDialog } from '#/lib/dootask'
import { useDraft } from '#/lib/draft'
import { Button } from '#/components/ui/button.tsx'
import { Input } from '#/components/ui/input.tsx'
import { Textarea } from '#/components/ui/textarea.tsx'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select.tsx'
import { DatePicker } from '#/components/ui/date-picker.tsx'
import { Drawer } from '#/components/ui/drawer.tsx'
import { OwnerPicker } from '#/components/ui/owner-picker.tsx'
import { Field } from '#/components/ui/form-field.tsx'
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from '#/components/ui/card.tsx'
import { Label } from '#/components/ui/label.tsx'
import {
  CustomerStatusBadge,
  OppStatusBadge,
  StageBadge,
  ToneBadge,
  ToneDot,
} from '#/components/ui/badge.tsx'
import type { Tone } from '#/components/ui/badge.tsx'
import { DetailSkeleton, DraftNotice, ErrorBar } from '#/components/ui/misc'
import { UserChip } from '#/components/ui/user-chip'
import { SubPageHeader } from '#/components/detail/breadcrumb-bar.tsx'
import { OwnerInlineEdit } from '#/components/detail/owner-field.tsx'
import { InlineDateEdit } from '#/components/detail/inline-date-field.tsx'
import { messageError, messageSuccess } from '#/lib/message'
import { TaskLinksSection } from '#/components/detail/task-links-section.tsx'
import { FollowUpsSection } from '#/components/detail/follow-ups-section.tsx'
import type { FollowUpsHandle } from '#/components/detail/follow-ups-section.tsx'
import { cn } from '#/lib/utils'

export const Route = createFileRoute('/customers/$id')({
  component: CustomerDetailPage,
})

interface Detail {
  customer: Customer
  contacts: Array<Contact>
  opportunities: Array<Opportunity>
  follow_ups: Array<FollowUp>
  task_links: Array<TaskLink>
}

function splitTags(tags: string | null): Array<string> {
  if (!tags) return []
  return tags
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
}

function CustomerDetailPage() {
  const { id } = Route.useParams()
  const navigate = useNavigate()
  const [data, setData] = useState<Detail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editOpen, setEditOpen] = useState(false)
  const followRef = useRef<FollowUpsHandle>(null)

  async function reload() {
    setError(null)
    try {
      const d = await api<Detail>(`/customers/${id}`)
      setData(d)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '加载失败')
    }
  }

  useEffect(() => {
    setData(null)
    reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  // 收集页面内所有 owner_id / follow_by 解析昵称与头像。
  const ownerIds: Array<number> = []
  if (data) {
    ownerIds.push(data.customer.owner_id)
    for (const o of data.opportunities) ownerIds.push(o.owner_id)
    for (const f of data.follow_ups) ownerIds.push(f.follow_by)
  }
  const userOf = useUsers(ownerIds)

  if (error) {
    return (
      <div className="space-y-4">
        <SubPageHeader
          backTo="/customers"
          backLabel="返回客户列表"
          title="客户详情"
        />
        <ErrorBar message={error} />
      </div>
    )
  }

  if (!data) {
    return (
      <div className="space-y-4">
        <SubPageHeader
          backTo="/customers"
          backLabel="返回客户列表"
          title="客户详情"
        />
        <DetailSkeleton />
      </div>
    )
  }

  const { customer } = data

  async function del() {
    const ok = await confirmDialog({
      title: '删除客户',
      content: `确定删除客户「${customer.name}」？此操作不可撤销。`,
      okText: '删除',
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api(`/customers/${id}`, { method: 'DELETE' })
      messageSuccess('客户已删除')
      navigate({ to: '/customers' })
    } catch (e) {
      messageError(e instanceof ApiError ? e.message : '删除失败')
    }
  }

  return (
    <div className="space-y-4">
      <SubPageHeader
        backTo="/customers"
        backLabel="返回客户列表"
        title={customer.name}
        badge={<CustomerStatusBadge status={customer.status} />}
        actions={
          <>
            <Button
              className="rounded-full px-4"
              onClick={() => followRef.current?.focusAdd()}
            >
              <Plus className="size-3.5" />
              添加跟进
            </Button>
            <Button
              variant="outline"
              className="rounded-full px-3.5"
              onClick={() => setEditOpen(true)}
            >
              <Pencil className="size-3.5" />
              编辑
            </Button>
            <Button
              variant="soft-destructive"
              className="rounded-full px-3.5"
              onClick={del}
            >
              <Trash2 className="size-3.5" />
              删除
            </Button>
          </>
        }
      />

      <CustomerInfoCard
        id={id}
        customer={customer}
        userOf={userOf}
        onChanged={reload}
      />
      <ContactsCard id={id} contacts={data.contacts} onChanged={reload} />
      <OpportunitiesCard
        id={id}
        opportunities={data.opportunities}
        userOf={userOf}
        onChanged={reload}
      />
      <TaskLinksSection
        entityType="customer"
        entityId={Number(id)}
        entityName={customer.name}
        taskLinks={data.task_links}
        onChanged={reload}
      />
      <FollowUpsSection
        ref={followRef}
        customerId={Number(id)}
        followUps={data.follow_ups}
        userOf={userOf}
        onChanged={reload}
      />

      <EditCustomerDrawer
        open={editOpen}
        onOpenChange={setEditOpen}
        id={id}
        customer={customer}
        onSaved={() => {
          setEditOpen(false)
          reload()
        }}
      />
    </div>
  )
}

/* ---------------- 客户信息 ---------------- */

function InfoItem({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <div className="grid gap-1">
      <Label className="text-xs font-medium text-[var(--text-3)]">{label}</Label>
      <div className="min-w-0 text-sm text-foreground">{children}</div>
    </div>
  )
}

function CustomerInfoCard({
  id,
  customer,
  userOf,
  onChanged,
}: {
  id: string
  customer: Customer
  userOf: (id: number) => UserLite
  onChanged: () => void
}) {
  const [statusBusy, setStatusBusy] = useState(false)
  const statusOptions = useCustomerStatusOptions()
  const overdue = isOverdue(customer.next_follow_at)
  const tags = splitTags(customer.tags)

  async function changeStatus(status: CustomerStatus) {
    if (status === customer.status) return
    setStatusBusy(true)
    try {
      await api<Customer>(`/customers/${id}`, {
        method: 'PATCH',
        json: { status },
      })
      onChanged()
      messageSuccess('状态已更新')
    } catch (e) {
      messageError(e instanceof ApiError ? e.message : '更新失败')
    } finally {
      setStatusBusy(false)
    }
  }

  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <CardTitle>客户信息</CardTitle>
      </CardHeader>
      <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <InfoItem label="公司">{customer.company || '—'}</InfoItem>
        <InfoItem label="状态">
          <Select
            value={customer.status}
            disabled={statusBusy}
            onValueChange={(v) => changeStatus(v)}
          >
            <SelectTrigger size="sm" className="w-28">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {statusOptions.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  <ToneDot tone={o.tone as Tone} />
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </InfoItem>
        <InfoItem label="来源">{customer.source || '—'}</InfoItem>
        <InfoItem label="负责人">
          <OwnerInlineEdit
            ownerId={customer.owner_id}
            userOf={userOf}
            onChange={async (oid) => {
              try {
                await api<Customer>(`/customers/${id}`, {
                  method: 'PATCH',
                  json: { owner_id: oid },
                })
                onChanged()
                messageSuccess('负责人已更新')
              } catch (e) {
                messageError(e instanceof ApiError ? e.message : '更新失败')
              }
            }}
          />
        </InfoItem>
        <InfoItem label="下次跟进时间">
          <InlineDateEdit
            label="下次跟进时间"
            value={customer.next_follow_at}
            overdue={overdue}
            onChange={async (next) => {
              try {
                await api<Customer>(`/customers/${id}`, {
                  method: 'PATCH',
                  json: { next_follow_at: next },
                })
                onChanged()
                messageSuccess('下次跟进时间已更新')
              } catch (e) {
                messageError(e instanceof ApiError ? e.message : '更新失败')
              }
            }}
          />
        </InfoItem>
        <InfoItem label="标签">
          {tags.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {tags.map((t) => (
                <ToneBadge key={t} tone="violet">
                  {t}
                </ToneBadge>
              ))}
            </div>
          ) : (
            '—'
          )}
        </InfoItem>
        <InfoItem label="创建时间">
          {formatDateTime(customer.created_at)}
        </InfoItem>
        <InfoItem label="备注">
          <span className="whitespace-pre-wrap">{customer.note || '—'}</span>
        </InfoItem>
      </CardContent>
    </Card>
  )
}

interface CustomerEditForm {
  name: string
  company: string
  source: string
  tags: string
  note: string
  ownerId: number
  nextFollowAt?: string
}

function customerEditForm(customer: Customer): CustomerEditForm {
  return {
    name: customer.name,
    company: customer.company ?? '',
    source: customer.source ?? '',
    tags: customer.tags ?? '',
    note: customer.note ?? '',
    ownerId: customer.owner_id,
    nextFollowAt: customer.next_follow_at?.slice(0, 10),
  }
}

function EditCustomerDrawer({
  open,
  onOpenChange,
  id,
  customer,
  onSaved,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  id: string
  customer: Customer
  onSaved: () => void
}) {
  const pristine = customerEditForm(customer)
  const [form, setForm] = useState(pristine)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const patch = (part: Partial<CustomerEditForm>) =>
    setForm((f) => ({ ...f, ...part }))
  const { name, company, source, tags, note, ownerId } = form

  // 仅在打开时同步当前资料，关闭退场动画期间绝不清空表单
  useEffect(() => {
    if (!open) return
    setForm(pristine)
    setError(null)
    setSubmitting(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const draft = useDraft(
    open ? `customer:edit:${id}` : null,
    form,
    pristine,
    (saved) => setForm({ ...pristine, ...saved }),
  )

  async function submit() {
    if (!name.trim()) {
      setError('请填写客户名')
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      await api<Customer>(`/customers/${id}`, {
        method: 'PATCH',
        json: {
          name: name.trim(),
          company: company.trim() || null,
          source: source.trim() || null,
          tags: tags.trim() || null,
          note: note.trim() || null,
          owner_id: ownerId > 0 ? ownerId : undefined,
          next_follow_at: form.nextFollowAt || null,
        },
      })
      draft.discard()
      onSaved()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '保存失败')
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title="编辑客户"
      sizeClassName="md:max-w-lg"
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            className="rounded-full px-4"
            disabled={submitting}
            onClick={() => onOpenChange(false)}
          >
            取消
          </Button>
          <Button
            type="button"
            className="rounded-full px-5"
            onClick={submit}
            disabled={submitting}
          >
            {submitting ? '保存中…' : '保存修改'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {draft.restored && <DraftNotice onClear={() => setForm(pristine)} />}

        <Field label="客户名 *">
          <Input
            value={name}
            onChange={(e) => patch({ name: e.target.value })}
            autoFocus
          />
        </Field>
        <Field label="公司">
          <Input
            value={company}
            onChange={(e) => patch({ company: e.target.value })}
          />
        </Field>
        <Field label="来源">
          <Input
            value={source}
            onChange={(e) => patch({ source: e.target.value })}
          />
        </Field>
        <Field label="标签（逗号分隔）">
          <Input
            value={tags}
            onChange={(e) => patch({ tags: e.target.value })}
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
        <Field label="下次跟进时间">
          <DatePicker
            value={form.nextFollowAt}
            onChange={(v) => patch({ nextFollowAt: v })}
            placeholder="下次跟进时间"
          />
        </Field>
        <Field label="备注">
          <Textarea
            value={note}
            onChange={(e) => patch({ note: e.target.value })}
          />
        </Field>

        {error && (
          <p className="text-sm text-[var(--danger-text)]">{error}</p>
        )}
      </div>
    </Drawer>
  )
}

/* ---------------- 联系人 ---------------- */

function ContactsCard({
  id,
  contacts,
  onChanged,
}: {
  id: string
  contacts: Array<Contact>
  onChanged: () => void
}) {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Contact | null>(null)

  function openCreate() {
    setEditing(null)
    setOpen(true)
  }
  function openEdit(c: Contact) {
    setEditing(c)
    setOpen(true)
  }

  async function del(c: Contact) {
    const ok = await confirmDialog({
      title: '删除联系人',
      content: `确定删除联系人「${c.name}」？`,
      okText: '删除',
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api(`/contacts/${c.id}`, { method: 'DELETE' })
      onChanged()
      messageSuccess('联系人已删除')
    } catch (e) {
      messageError(e instanceof ApiError ? e.message : '删除失败')
    }
  }

  return (
    <Card className={cn('overflow-hidden', contacts.length > 0 && 'pb-0')}>
      <CardHeader>
        <CardTitle>联系人</CardTitle>
        <CardAction>
          <Button
            variant="outline"
            size="sm"
            className="rounded-full"
            onClick={openCreate}
          >
            <Plus className="size-3.5" />
            新增联系人
          </Button>
        </CardAction>
      </CardHeader>
      {contacts.length === 0 ? (
        <CardContent>
          <p className="text-sm text-[var(--text-3)]">暂无联系人</p>
        </CardContent>
      ) : (
        <ul className="divide-y divide-[var(--separator)] border-t border-[var(--separator)]">
          {contacts.map((c) => (
            <li
              key={c.id}
              className="flex flex-wrap items-start justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-[var(--fill-subtle)]"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-foreground">{c.name}</span>
                  {c.title && (
                    <span className="text-xs text-[var(--text-3)]">
                      {c.title}
                    </span>
                  )}
                  {c.is_primary === 1 && (
                    <ToneBadge tone="blue">主要联系人</ToneBadge>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-[var(--text-2)]">
                  {c.phone && (
                    <span className="tabular-nums">电话：{c.phone}</span>
                  )}
                  {c.email && (
                    <span className="break-all">邮箱：{c.email}</span>
                  )}
                </div>
                {c.note && (
                  <p className="mt-1 text-xs text-[var(--text-3)]">{c.note}</p>
                )}
              </div>
              <div className="flex shrink-0 gap-1">
                <Button variant="ghost" size="sm" onClick={() => openEdit(c)}>
                  编辑
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-[var(--danger-text)] hover:text-[var(--danger-text)]"
                  onClick={() => del(c)}
                >
                  删除
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <ContactDrawer
        open={open}
        onOpenChange={setOpen}
        customerId={id}
        contact={editing}
        onSaved={() => {
          setOpen(false)
          onChanged()
        }}
      />
    </Card>
  )
}

interface ContactForm {
  name: string
  title: string
  phone: string
  email: string
  note: string
  isPrimary: boolean
}

function contactForm(contact: Contact | null): ContactForm {
  return {
    name: contact?.name ?? '',
    title: contact?.title ?? '',
    phone: contact?.phone ?? '',
    email: contact?.email ?? '',
    note: contact?.note ?? '',
    isPrimary: contact?.is_primary === 1,
  }
}

function ContactDrawer({
  open,
  onOpenChange,
  customerId,
  contact,
  onSaved,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  customerId: string
  contact: Contact | null
  onSaved: () => void
}) {
  // 冻结关闭退场期间的编辑对象，防止退场动画里标题与表单抖动
  const [frozenContact, setFrozenContact] = useState<Contact | null>(contact)
  const activeContact = open ? contact : frozenContact

  const pristine = contactForm(activeContact)
  const [form, setForm] = useState(pristine)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const patch = (part: Partial<ContactForm>) =>
    setForm((f) => ({ ...f, ...part }))
  const { name, title, phone, email, note, isPrimary } = form

  useEffect(() => {
    if (!open) return
    setFrozenContact(contact)
    setForm(contactForm(contact))
    setError(null)
    setSubmitting(false)
  }, [open, contact])

  const draft = useDraft(
    open
      ? contact
        ? `contact:edit:${contact.id}`
        : `contact:new:${customerId}`
      : null,
    form,
    pristine,
    (saved) => setForm({ ...pristine, ...saved }),
  )

  async function submit() {
    if (!name.trim()) {
      setError('请填写姓名')
      return
    }
    setSubmitting(true)
    setError(null)
    const payload = {
      name: name.trim(),
      title: title.trim() || null,
      phone: phone.trim() || null,
      email: email.trim() || null,
      note: note.trim() || null,
      is_primary: isPrimary ? 1 : 0,
    }
    try {
      if (activeContact) {
        await api(`/contacts/${activeContact.id}`, {
          method: 'PATCH',
          json: payload,
        })
      } else {
        await api('/contacts', {
          method: 'POST',
          json: { customer_id: Number(customerId), ...payload },
        })
      }
      draft.discard()
      onSaved()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '保存失败')
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={activeContact ? '编辑联系人' : '新增联系人'}
      sizeClassName="md:max-w-md"
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            className="rounded-full px-4"
            disabled={submitting}
            onClick={() => onOpenChange(false)}
          >
            取消
          </Button>
          <Button
            type="button"
            className="rounded-full px-5"
            onClick={submit}
            disabled={submitting}
          >
            {submitting ? '保存中…' : '保存'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {draft.restored && <DraftNotice onClear={() => setForm(pristine)} />}
        <Field label="姓名 *">
          <Input
            value={name}
            onChange={(e) => patch({ name: e.target.value })}
            autoFocus
          />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="职位">
            <Input
              value={title}
              onChange={(e) => patch({ title: e.target.value })}
            />
          </Field>
          <Field label="电话">
            <Input
              value={phone}
              onChange={(e) => patch({ phone: e.target.value })}
            />
          </Field>
        </div>
        <Field label="邮箱">
          <Input
            value={email}
            onChange={(e) => patch({ email: e.target.value })}
          />
        </Field>
        <Field label="备注">
          <Textarea
            value={note}
            onChange={(e) => patch({ note: e.target.value })}
          />
        </Field>
        <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            checked={isPrimary}
            onChange={(e) => patch({ isPrimary: e.target.checked })}
            className="size-4 rounded accent-[var(--brand)]"
          />
          设为主要联系人
        </label>
        {error && (
          <p className="text-sm text-[var(--danger-text)]">{error}</p>
        )}
      </div>
    </Drawer>
  )
}

/* ---------------- 商机 ---------------- */

function OpportunitiesCard({
  id,
  opportunities,
  userOf,
  onChanged,
}: {
  id: string
  opportunities: Array<Opportunity>
  userOf: (id: number) => UserLite
  onChanged: () => void
}) {
  const [newOppOpen, setNewOppOpen] = useState(false)

  return (
    <Card className={cn('overflow-hidden', opportunities.length > 0 && 'pb-0')}>
      <CardHeader>
        <CardTitle>商机</CardTitle>
        <CardAction>
          <Button
            variant="outline"
            size="sm"
            className="rounded-full"
            onClick={() => setNewOppOpen(true)}
          >
            <Plus className="size-3.5" />
            新建商机
          </Button>
        </CardAction>
      </CardHeader>
      {opportunities.length === 0 ? (
        <CardContent>
          <p className="text-sm text-[var(--text-3)]">暂无商机</p>
        </CardContent>
      ) : (
        <ul className="divide-y divide-[var(--separator)] border-t border-[var(--separator)]">
          {opportunities.map((o) => (
            <li key={o.id}>
              <Link
                to="/opportunities/$id"
                params={{ id: String(o.id) }}
                className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-5 py-3.5 transition-colors outline-none hover:bg-[var(--fill-subtle)] focus-visible:bg-[var(--fill)]"
              >
                <span className="min-w-32 flex-1 font-medium text-foreground">
                  {o.title}
                </span>
                <StageBadge stage={o.stage} />
                <OppStatusBadge status={o.status} />
                <span className="text-sm font-medium tabular-nums text-[var(--text-2)]">
                  {formatMoney(o.amount)}
                </span>
                <UserChip
                  user={userOf(o.owner_id)}
                  className="text-xs text-[var(--text-3)]"
                />
              </Link>
            </li>
          ))}
        </ul>
      )}

      <NewOpportunityDrawer
        open={newOppOpen}
        onOpenChange={setNewOppOpen}
        customerId={id}
        onCreated={() => {
          setNewOppOpen(false)
          onChanged()
        }}
      />
    </Card>
  )
}

interface OpportunityForm {
  title: string
  stage: OpportunityStage
  amount: string
  expectedCloseAt?: string
  /** null = 默认当前用户 */
  ownerId: number | null
}

function NewOpportunityDrawer({
  open,
  onOpenChange,
  customerId,
  onCreated,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  customerId: string
  onCreated: () => void
}) {
  const stageOptions = useOpportunityStageOptions()
  const pristine: OpportunityForm = {
    title: '',
    stage: stageOptions[0]?.value ?? 'initial',
    amount: '',
    ownerId: null,
  }
  const [form, setForm] = useState(pristine)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const patch = (part: Partial<OpportunityForm>) =>
    setForm((f) => ({ ...f, ...part }))
  const { title, stage, amount, ownerId } = form

  useEffect(() => {
    if (!open) return
    setForm(pristine)
    setError(null)
    setSubmitting(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const draft = useDraft(
    open ? `opportunity:new:${customerId}` : null,
    form,
    pristine,
    (saved) => setForm({ ...pristine, ...saved }),
  )

  async function submit() {
    if (!title.trim()) {
      setError('请填写商机标题')
      return
    }
    const amountNum = amount.trim() === '' ? undefined : Number(amount)
    if (amountNum !== undefined && !Number.isFinite(amountNum)) {
      setError('金额必须是数字')
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      await api<Opportunity>('/opportunities', {
        method: 'POST',
        json: {
          customer_id: Number(customerId),
          title: title.trim(),
          stage,
          amount: amountNum,
          expected_close_at: form.expectedCloseAt || undefined,
          owner_id: ownerId && ownerId > 0 ? ownerId : undefined,
        },
      })
      draft.discard()
      onCreated()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '创建失败')
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title="新建商机"
      sizeClassName="md:max-w-lg"
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            className="rounded-full px-4"
            disabled={submitting}
            onClick={() => onOpenChange(false)}
          >
            取消
          </Button>
          <Button
            type="button"
            className="rounded-full px-5"
            onClick={submit}
            disabled={submitting}
          >
            {submitting ? '提交中…' : '创建商机'}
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
            placeholder="请输入商机标题"
            autoFocus
          />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="阶段">
            <Select value={stage} onValueChange={(v) => patch({ stage: v })}>
              <SelectTrigger className="w-full">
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
          </Field>
          <Field label="金额">
            <Input
              type="number"
              value={amount}
              onChange={(e) => patch({ amount: e.target.value })}
              placeholder="0"
            />
          </Field>
        </div>
        <Field label="预计成交时间">
          <DatePicker
            value={form.expectedCloseAt}
            onChange={(v) => patch({ expectedCloseAt: v })}
            placeholder="预计成交时间"
          />
        </Field>
        <Field label="负责人">
          <OwnerPicker
            value={ownerId}
            onChange={(next) => patch({ ownerId: next })}
            allowDefault
          />
        </Field>
        {error && (
          <p className="text-sm text-[var(--danger-text)]">{error}</p>
        )}
      </div>
    </Drawer>
  )
}
