import { useEffect, useState } from 'react'
import { MessageSquare, Plus, Trash2, UserPlus } from 'lucide-react'
import { Drawer } from './Drawer'
import { AppSelect } from './AppSelect'
import { UserChip } from './UserChip'
import { api } from '@/lib/api'
import {
  confirmAction,
  fetchHostUsers,
  pickGroupFromHost,
  pickUsersFromHost,
  showToast,
  type HostUserSummary,
} from '@/lib/host'
import { t, type Lang } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { Project, ProjectMember, QARuleConfig, Role } from '@/lib/types'

interface ProjectDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  project: Project | null
  initialTab?: 'settings' | 'members'
  lang: Lang
  onSaved: (project: Project) => void
}

const DEFAULT_QA: QARuleConfig = {
  printf: true,
  bracesIcu: true,
  htmlTags: true,
  quotes: true,
  whitespaceNewline: true,
  requiredPlurals: true,
  glossary: true,
  maxLength: true,
}

export function ProjectDrawer({
  open,
  onOpenChange,
  project,
  initialTab = 'settings',
  lang,
  onSaved,
}: ProjectDrawerProps) {
  const displayProject = useFrozenSnapshot(project, open)
  const isEdit = Boolean(displayProject)

  const [tab, setTab] = useState<'settings' | 'members'>(initialTab)
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [description, setDescription] = useState('')
  const [branch, setBranch] = useState('main')
  const [sourceLocale, setSourceLocale] = useState('zh-CN')
  const [targetLocalesText, setTargetLocalesText] = useState('en-US, ja-JP')
  const [fallbackPolicy, setFallbackPolicy] = useState<'block' | 'source'>('block')
  const [dueDate, setDueDate] = useState('')
  const [notifyDialogId, setNotifyDialogId] = useState(0)
  const [notifyGroupName, setNotifyGroupName] = useState('')
  const [qaRules, setQaRules] = useState<QARuleConfig>(DEFAULT_QA)
  const [saving, setSaving] = useState(false)

  // Members state
  const [members, setMembers] = useState<ProjectMember[]>([])
  const [avatars, setAvatars] = useState<Record<number, HostUserSummary>>({})
  const [memberRole, setMemberRole] = useState<Role>('translator')
  const [memberLocales, setMemberLocales] = useState<string[]>([])
  const [manualUserId, setManualUserId] = useState('')
  const [manualUserName, setManualUserName] = useState('')

  useEffect(() => {
    if (!open) return
    setTab(project ? initialTab : 'settings')
    if (project) {
      setName(project.name)
      setSlug(project.slug)
      setDescription(project.description || '')
      setBranch(project.branch || 'main')
      setSourceLocale(project.sourceLocale || 'zh-CN')
      setTargetLocalesText(project.targetLocales.join(', '))
      setFallbackPolicy(project.fallbackPolicy || 'block')
      setDueDate(project.dueDate || '')
      setNotifyDialogId(project.notifyDialogId || 0)
      setNotifyGroupName(project.notifyDialogId ? `Group #${project.notifyDialogId}` : '')
      setQaRules(project.qaRules || DEFAULT_QA)
      setMemberLocales(project.targetLocales.slice(0, 1))
      loadMembers(project.id)
    } else {
      setName('')
      setSlug('')
      setDescription('')
      setBranch('main')
      setSourceLocale('zh-CN')
      setTargetLocalesText('en-US, ja-JP, de-DE')
      setFallbackPolicy('block')
      setDueDate('')
      setNotifyDialogId(0)
      setNotifyGroupName('')
      setQaRules(DEFAULT_QA)
      setMembers([])
    }
  }, [open, project, initialTab])

  const loadMembers = async (projectId: string) => {
    try {
      const res = await api.listMembers(projectId)
      setMembers(res.members)
      const hydrated = await fetchHostUsers(res.members.map((m) => m.userId))
      const map: Record<number, HostUserSummary> = {}
      for (const h of hydrated) map[h.userid] = h
      setAvatars(map)
    } catch {
      // ignore
    }
  }

  const handleSaveProject = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      showToast('error', lang === 'zh' ? '请填写项目名称' : 'Project name is required')
      return
    }
    const targetLocales = targetLocalesText
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    setSaving(true)
    try {
      const res = isEdit && displayProject
        ? await api.updateProject(displayProject.id, {
            name: name.trim(),
            description: description.trim(),
            branch: branch.trim() || 'main',
            targetLocales,
            fallbackPolicy,
            notifyDialogId,
            dueDate: dueDate.trim(),
            qaRules,
          })
        : await api.createProject({
            slug: slug.trim() || undefined,
            name: name.trim(),
            description: description.trim(),
            branch: branch.trim() || 'main',
            sourceLocale: sourceLocale.trim() || 'zh-CN',
            targetLocales,
            fallbackPolicy,
            notifyDialogId,
            dueDate: dueDate.trim(),
            qaRules,
          })
      showToast('success', t(lang, 'saveSuccess'))
      onSaved(res.project)
      onOpenChange(false)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  const handlePickGroup = async () => {
    const grp = await pickGroupFromHost()
    if (grp) {
      setNotifyDialogId(grp.dialogId)
      setNotifyGroupName(grp.name)
    }
  }

  const handlePickMembers = async () => {
    if (!displayProject) return
    const picked = await pickUsersFromHost([], 10)
    if (!picked || picked.length === 0) return
    const localesToAssign =
      memberRole === 'admin' || memberRole === 'developer' ? [] : memberLocales
    if ((memberRole === 'translator' || memberRole === 'reviewer') && localesToAssign.length === 0) {
      showToast('warning', lang === 'zh' ? '请先勾选至少一个授权语言' : 'Select at least one authorized locale')
      return
    }
    try {
      for (const u of picked) {
        await api.upsertMember(displayProject.id, {
          userId: u.userid,
          userName: u.nickname,
          role: memberRole,
          allowedLocales: localesToAssign,
        })
      }
      showToast('success', t(lang, 'saveSuccess'))
      await loadMembers(displayProject.id)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to assign member')
    }
  }

  const handleAddManualMember = async () => {
    if (!displayProject) return
    const uid = Number(manualUserId)
    if (!uid || uid <= 0) return
    const localesToAssign =
      memberRole === 'admin' || memberRole === 'developer' ? [] : memberLocales
    try {
      await api.upsertMember(displayProject.id, {
        userId: uid,
        userName: manualUserName.trim() || `User #${uid}`,
        role: memberRole,
        allowedLocales: localesToAssign,
      })
      setManualUserId('')
      setManualUserName('')
      showToast('success', t(lang, 'saveSuccess'))
      await loadMembers(displayProject.id)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to assign member')
    }
  }

  const handleRemoveMember = async (m: ProjectMember) => {
    if (!displayProject) return
    const ok = await confirmAction({
      title: t(lang, 'confirmRemoveMemberTitle'),
      content: `${m.userName || `#${m.userId}`} — ${t(lang, 'confirmRemoveMemberMsg')}`,
      danger: true,
    })
    if (!ok) return
    try {
      await api.deleteMember(displayProject.id, m.userId)
      showToast('success', t(lang, 'saveSuccess'))
      await loadMembers(displayProject.id)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Delete failed')
    }
  }

  const toggleLocale = (loc: string) => {
    setMemberLocales((prev) =>
      prev.includes(loc) ? prev.filter((x) => x !== loc) : [...prev, loc],
    )
  }

  const qaItems: Array<{ key: keyof QARuleConfig; zh: string; en: string }> = [
    { key: 'bracesIcu', zh: '花括号 / ICU 占位符 ({name}, plural)', en: 'Braces / ICU placeholders ({name}, plural)' },
    { key: 'printf', zh: 'Printf 占位符 (%s, %d, %1$s)', en: 'Printf placeholders (%s, %d, %1$s)' },
    { key: 'htmlTags', zh: 'HTML 标签成对校验', en: 'Paired HTML tags' },
    { key: 'requiredPlurals', zh: '目标语言必需复数形式', en: 'Required CLDR plural forms' },
    { key: 'glossary', zh: '术语库（禁译词/禁用词硬拦截）', en: 'Glossary (DNT & forbidden hard check)' },
    { key: 'quotes', zh: '成对引号检查（软警告）', en: 'Paired quotation marks (soft)' },
    { key: 'whitespaceNewline', zh: '首尾空白与换行一致性（软警告）', en: 'Leading/trailing space & newlines (soft)' },
    { key: 'maxLength', zh: '最大字符长度限制（软警告）', en: 'Max character length (soft)' },
  ]

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? t(lang, 'editProject') : t(lang, 'newProject')}
      description={displayProject?.slug}
      sizeClassName="md:max-w-xl"
      footer={
        tab === 'settings' ? (
          <>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] transition-colors l10n-hover-button"
            >
              {t(lang, 'cancel')}
            </button>
            <button
              type="submit"
              form="l10n-project-form"
              disabled={saving}
              className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors l10n-hover-primary disabled:opacity-50"
            >
              {saving ? '...' : t(lang, 'save')}
            </button>
          </>
        ) : undefined
      }
    >
      {isEdit && (
        <div className="mb-4 inline-flex w-full rounded-[12px] bg-[var(--fill)] p-0.5">
          <button
            type="button"
            onClick={() => setTab('settings')}
            className={`h-[28px] flex-1 rounded-[10px] text-xs font-medium transition-colors ${
              tab === 'settings'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={tab === 'settings' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            {t(lang, 'editProject')}
          </button>
          <button
            type="button"
            onClick={() => setTab('members')}
            className={`h-[28px] flex-1 rounded-[10px] text-xs font-medium transition-colors ${
              tab === 'members'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={tab === 'members' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            {t(lang, 'members')} ({members.length})
          </button>
        </div>
      )}

      {tab === 'settings' ? (
        <form id="l10n-project-form" onSubmit={handleSaveProject} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {lang === 'zh' ? '项目名称 *' : 'Project Name *'}
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={lang === 'zh' ? '如：订单中心' : 'e.g. Order Hub'}
                className="l10n-input"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                Slug
              </label>
              <input
                type="text"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                disabled={isEdit}
                placeholder="order-hub"
                className="l10n-input disabled:opacity-60"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '项目说明' : 'Description'}
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="l10n-textarea"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t(lang, 'sourceLocale')}
              </label>
              <input
                type="text"
                value={sourceLocale}
                onChange={(e) => setSourceLocale(e.target.value)}
                disabled={isEdit}
                className="l10n-input disabled:opacity-60"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t(lang, 'branch')}
              </label>
              <input
                type="text"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="l10n-input"
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {lang === 'zh' ? '交付截止日' : 'Due Date'}
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="l10n-input"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t(lang, 'targetLocales')}
            </label>
            <input
              type="text"
              value={targetLocalesText}
              onChange={(e) => setTargetLocalesText(e.target.value)}
              placeholder="en-US, ja-JP, de-DE"
              className="l10n-input font-mono text-xs"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t(lang, 'fallbackPolicy')}
              </label>
              <AppSelect
                value={fallbackPolicy}
                onValueChange={(v) => setFallbackPolicy(v as 'block' | 'source')}
                options={[
                  { value: 'block', label: t(lang, 'fallbackBlock') },
                  { value: 'source', label: t(lang, 'fallbackSource') },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t(lang, 'selectGroup')}
              </label>
              <button
                type="button"
                onClick={handlePickGroup}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 w-full items-center gap-2 rounded-lg bg-[var(--fill)] px-3 text-left text-xs text-[var(--text)] transition-colors l10n-hover-fill"
              >
                <MessageSquare className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
                <span className="min-w-0 flex-1 truncate">
                  {notifyGroupName || (lang === 'zh' ? '选择通知群组（可选）' : 'Choose group (optional)')}
                </span>
              </button>
            </div>
          </div>

          <div className="border-t border-[var(--separator)] pt-4">
            <h4 className="mb-2.5 text-xs font-semibold text-[var(--text)]">
              {lang === 'zh' ? '项目质检规则配置' : 'Project Quality Gate Rules'}
            </h4>
            <div className="space-y-2">
              {qaItems.map((item) => (
                <label
                  key={item.key}
                  className="flex cursor-pointer items-start gap-2.5 text-[13px] text-[var(--text)]"
                >
                  <span className="flex h-5 items-center">
                    <input
                      type="checkbox"
                      checked={qaRules[item.key]}
                      onChange={(e) =>
                        setQaRules((prev) => ({ ...prev, [item.key]: e.target.checked }))
                      }
                      className="h-4 w-4 accent-[var(--brand)]"
                    />
                  </span>
                  <span className="leading-5">{lang === 'zh' ? item.zh : item.en}</span>
                </label>
              ))}
            </div>
          </div>
        </form>
      ) : (
        <div className="space-y-4">
          <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {lang === 'zh' ? '分配角色' : 'Role'}
                </label>
                <AppSelect
                  value={memberRole}
                  onValueChange={(v) => setMemberRole(v as Role)}
                  options={[
                    { value: 'translator', label: t(lang, 'roleTranslator') },
                    { value: 'reviewer', label: t(lang, 'roleReviewer') },
                    { value: 'developer', label: t(lang, 'roleDeveloper') },
                    { value: 'admin', label: t(lang, 'roleAdmin') },
                  ]}
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={handlePickMembers}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors l10n-hover-primary whitespace-nowrap"
                >
                  <UserPlus className="h-3.5 w-3.5 shrink-0" />
                  {t(lang, 'selectMembers')}
                </button>
              </div>
            </div>

            {(memberRole === 'translator' || memberRole === 'reviewer') && displayProject && (
              <div>
                <span className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t(lang, 'allowedLocales')}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {displayProject.targetLocales.map((loc) => {
                    const active = memberLocales.includes(loc)
                    return (
                      <button
                        key={loc}
                        type="button"
                        onClick={() => toggleLocale(loc)}
                        className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                          active
                            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                            : 'bg-[var(--fill)] text-[var(--text-2)]'
                        }`}
                      >
                        {loc}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Standalone fallback add by userId if host selectUsers unavailable */}
            <div className="flex items-center gap-2 pt-1">
              <input
                type="number"
                value={manualUserId}
                onChange={(e) => setManualUserId(e.target.value)}
                placeholder={lang === 'zh' ? '或输入成员 ID' : 'Or User ID'}
                className="l10n-input w-28"
              />
              <input
                type="text"
                value={manualUserName}
                onChange={(e) => setManualUserName(e.target.value)}
                placeholder={lang === 'zh' ? '姓名' : 'Name'}
                className="l10n-input flex-1"
              />
              <button
                type="button"
                onClick={handleAddManualMember}
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] l10n-hover-button"
              >
                <Plus className="h-3.5 w-3.5" />
                {lang === 'zh' ? '添加' : 'Add'}
              </button>
            </div>
          </div>

          <div className="divide-y divide-[var(--separator)]">
            {members.map((m) => {
              const prof = avatars[m.userId]
              return (
                <div key={m.id} className="flex items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0 flex-1">
                    <UserChip
                      userId={m.userId}
                      name={prof?.nickname || m.userName || `#${m.userId}`}
                      avatar={prof?.avatar}
                      compact
                    />
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-3)]">
                      <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-medium text-[var(--text-2)]">
                        {m.role}
                      </span>
                      {m.role === 'admin' || m.role === 'developer' ? (
                        <span>{lang === 'zh' ? '全部语言' : 'All locales'}</span>
                      ) : (
                        m.allowedLocales.map((l) => (
                          <span
                            key={l}
                            className="rounded bg-[var(--primary-soft)] px-1.5 py-0.5 font-mono text-[var(--primary-text)]"
                          >
                            {l}
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveMember(m)}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                    aria-label={t(lang, 'delete')}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </Drawer>
  )
}
