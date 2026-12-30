import { useEffect, useState } from 'react'
import { CheckSquare, Globe2, Loader2, Lock, User } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import {
  createEntryTaskSafe,
  openUserCardSafe,
  pickUsersSafe,
  showToast,
} from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Entry } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export function TriageDrawer({
  open,
  onOpenChange,
  entry,
  canManageChannel,
  onUpdated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  entry: Entry | null
  canManageChannel: boolean
  onUpdated: (updated: Entry) => void
}) {
  const { t, locale } = useI18n()
  const displayEntry = useFrozenSnapshot(entry, open)

  const [status, setStatus] = useState<'pending' | 'claimed' | 'followed' | 'ignored'>('pending')
  const [priority, setPriority] = useState<'normal' | 'high' | 'urgent'>('normal')
  const [assigneeId, setAssigneeId] = useState(0)
  const [assigneeName, setAssigneeName] = useState('')
  const [assigneeAvatar, setAssigneeAvatar] = useState('')
  const [note, setNote] = useState('')
  const [approvedPublic, setApprovedPublic] = useState(false)
  const [approvedTitle, setApprovedTitle] = useState('')
  const [saving, setSaving] = useState(false)
  const [creatingTask, setCreatingTask] = useState(false)

  useEffect(() => {
    if (!open || !entry) return
    setStatus(entry.triage.status)
    setPriority(entry.triage.priority)
    setAssigneeId(entry.triage.assignee_id)
    setAssigneeName(entry.triage.assignee_name)
    setAssigneeAvatar(entry.triage.assignee_avatar)
    setNote(entry.triage.note)
    setApprovedPublic(entry.triage.approved_for_public)
    setApprovedTitle(entry.triage.approved_title || entry.title)
  }, [open, entry])

  const isPrivateSource = displayEntry?.source_scope === 'private_personal'

  const handlePickAssignee = async () => {
    const res = await pickUsersSafe({
      selected: assigneeId ? [assigneeId] : [],
      max: 1,
      title: locale === 'zh' ? '选择研判认领人' : 'Assign Triage Owner',
    })
    if (res.status === 'picked') {
      const picked = res.users[0]
      if (picked) {
        setAssigneeId(picked.userid)
        setAssigneeName(picked.nickname)
        setAssigneeAvatar(picked.avatar || '')
        if (status === 'pending') setStatus('claimed')
      } else {
        setAssigneeId(0)
        setAssigneeName('')
        setAssigneeAvatar('')
      }
    } else if (res.status === 'standalone') {
      void showToast('info', t('standaloneBanner'))
    }
  }

  const handleTurnIntoTask = async () => {
    if (!entry) return
    setCreatingTask(true)
    try {
      const res = await createEntryTaskSafe({
        entryTitle: entry.title,
        sourceTitle: entry.source_title,
        channelName: entry.channel_name,
        summary: entry.summary_text,
        originalUrl: entry.canonical_url,
        triageNote: note,
        owner: assigneeId > 0 ? [assigneeId] : undefined,
      })
      if (!res) {
        void showToast(
          'info',
          locale === 'zh'
            ? '未创建任务（已取消或当前不在工作台宿主环境）'
            : 'Task not created (cancelled or host unavailable)',
        )
        return
      }
      const updated = await api.linkTask(entry.id, res.taskId, res.taskName)
      onUpdated(updated)
      void showToast('success', locale === 'zh' ? `已关联任务 #${res.taskId}` : `Linked task #${res.taskId}`)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Failed to link task')
    } finally {
      setCreatingTask(false)
    }
  }

  const handleSave = async () => {
    if (!entry) return
    setSaving(true)
    try {
      let updated = await api.updateTriage(entry.id, {
        status,
        priority,
        assignee_id: assigneeId,
        assignee_name: assigneeName,
        assignee_avatar: assigneeAvatar,
        note,
        version: entry.triage.version,
      })
      if (
        canManageChannel &&
        !isPrivateSource &&
        (approvedPublic !== entry.triage.approved_for_public ||
          (approvedPublic && approvedTitle.trim() !== entry.triage.approved_title))
      ) {
        updated = await api.setPublicApproval(
          entry.id,
          approvedPublic,
          approvedTitle.trim() || entry.title,
        )
      }
      onUpdated(updated)
      void showToast('success', locale === 'zh' ? '团队研判状态已更新（不影响他人个人未读）' : 'Triage updated')
      onOpenChange(false)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Update failed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('triageAction')}
      description={displayEntry?.title}
      footer={
        <>
          <button
            type="button"
            disabled={creatingTask}
            onClick={() => void handleTurnIntoTask()}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] fd-hover-fill disabled:opacity-50"
          >
            {creatingTask ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <CheckSquare className="h-3.5 w-3.5" />
            )}
            <span>{t('turnIntoTask')}</span>
          </button>
          <div className="flex-1" />
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text-2)] fd-hover-fill"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white fd-hover-primary disabled:opacity-50"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{saving ? t('saving') : t('save')}</span>
          </button>
        </>
      }
    >
      {displayEntry && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '研判状态' : 'Triage Status'}
              </label>
              <AppSelect
                value={status}
                onValueChange={(v) => setStatus(v as typeof status)}
                options={[
                  { value: 'pending', label: t('triagePending') },
                  { value: 'claimed', label: t('triageClaimed') },
                  { value: 'followed', label: t('triageFollowed') },
                  { value: 'ignored', label: t('triageIgnored') },
                ]}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '优先级' : 'Priority'}
              </label>
              <AppSelect
                value={priority}
                onValueChange={(v) => setPriority(v as typeof priority)}
                options={[
                  { value: 'normal', label: t('priorityNormal') },
                  { value: 'high', label: t('priorityHigh') },
                  { value: 'urgent', label: t('priorityUrgent') },
                ]}
              />
            </div>
          </div>

          {/* 20x20 Avatar optical center alignment: pl-[10px] pr-3 gap-1.5 (selected) vs px-3 gap-2 (unselected) */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '认领负责人' : 'Assignee'}
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handlePickAssignee()}
                className={`inline-flex h-10 md:h-8 flex-1 min-w-0 items-center rounded-[10px] md:rounded-lg bg-[var(--fill)] text-xs text-[var(--text)] fd-hover-fill ${
                  assigneeId > 0 ? 'pl-[10px] pr-3 gap-1.5' : 'px-3 gap-2'
                }`}
              >
                {assigneeId > 0 ? (
                  assigneeAvatar ? (
                    <img
                      src={assigneeAvatar}
                      alt={assigneeName}
                      className="h-5 w-5 shrink-0 rounded-full object-cover"
                    />
                  ) : (
                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--brand)] text-[10px] font-semibold text-white">
                      {(assigneeName || '#').slice(0, 1).toUpperCase()}
                    </span>
                  )
                ) : (
                  <User className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
                )}
                <span className="min-w-0 flex-1 truncate text-left">
                  {assigneeId > 0
                    ? assigneeName || `#${assigneeId}`
                    : locale === 'zh'
                      ? '选择认领成员'
                      : 'Select member'}
                </span>
              </button>
              {assigneeId > 0 && (
                <button
                  type="button"
                  onClick={() => void openUserCardSafe(assigneeId)}
                  className="inline-flex h-10 md:h-8 shrink-0 items-center rounded-[10px] md:rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] fd-hover-fill"
                >
                  {locale === 'zh' ? '名片' : 'Card'}
                </button>
              )}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '团队研判结论与跟进说明' : 'Triage Note'}
            </label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              placeholder={
                locale === 'zh'
                  ? '记录影响评估、处理人或忽略原因（频道成员共享可见）…'
                  : 'Document impact assessment or next steps for the channel…'
              }
              className="fd-textarea"
            />
          </div>

          {displayEntry.triage.linked_task_id > 0 && (
            <div className="rounded-xl bg-[var(--info-soft)] px-3.5 py-2.5 text-xs text-[var(--info-text)]">
              {locale === 'zh' ? '已关联工作任务：' : 'Linked task: '}#
              {displayEntry.triage.linked_task_id}{' '}
              {displayEntry.triage.linked_task_name}
            </div>
          )}

          {/* Public Curation Approval Section (strictly forbidden for private sources!) */}
          <div className="border-t border-[var(--separator)] pt-4">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-[var(--text)]">
              {isPrivateSource ? (
                <Lock className="h-3.5 w-3.5 text-[var(--danger-text)]" />
              ) : (
                <Globe2 className="h-3.5 w-3.5 text-[var(--primary-text)]" />
              )}
              <span>
                {locale === 'zh'
                  ? '公开精选入选审核（仅对外发布标题与原链）'
                  : 'Public Curated Feed Approval (Title + Original Link Only)'}
              </span>
            </div>

            {isPrivateSource ? (
              <p className="rounded-xl bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger-text)]">
                {t('privateNoPublicHint')}
              </p>
            ) : (
              <div className="space-y-3">
                <label className="flex cursor-pointer items-start gap-2.5 text-xs text-[var(--text-2)]">
                  <span className="flex h-5 items-center">
                    <input
                      type="checkbox"
                      disabled={!canManageChannel}
                      checked={approvedPublic}
                      onChange={(e) => setApprovedPublic(e.target.checked)}
                      className="h-4 w-4 accent-[var(--brand)]"
                    />
                  </span>
                  <span className="leading-5">
                    {locale === 'zh'
                      ? '批准入选本频道公开精选（外部来宾仅可见下方批准标题与原站链接）'
                      : 'Approve for public curated share (external viewers only see the approved title and original link)'}
                  </span>
                </label>

                {approvedPublic && (
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                      {locale === 'zh' ? '对外批准标题' : 'Approved Public Title'}
                    </label>
                    <input
                      type="text"
                      disabled={!canManageChannel}
                      value={approvedTitle}
                      onChange={(e) => setApprovedTitle(e.target.value)}
                      className="fd-input"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </Drawer>
  )
}
