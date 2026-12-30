import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Copy,
  Plus,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react'
import { PriorityBadge, UserChip } from '#/components/TestBadges'
import { AppSelect } from '#/components/ui/AppSelect'
import {
  createCaseApi,
  deleteCaseApi,
  duplicateCaseApi,
  updateCaseApi,
} from '#/lib/api'
import { useBackLayer } from '#/lib/back-intercept'
import { CASE_PRIORITIES, CASE_TYPES } from '#/lib/domain'
import {
  confirmAction,
  fetchUserProfileCached,
  pickDooTaskUsers,
  registerBeforeClose,
  showToast,
} from '#/lib/dootask'
import { holdDrawerCapsule } from '#/lib/host-layout'
import { useLocale } from '#/lib/i18n'
import { useAnimatedPresence } from '#/lib/use-animated-presence'
import type {
  AuthUser,
  CasePriority,
  CaseType,
  TestCase,
  TestModule,
  TestStep,
} from '#/lib/types'

interface CaseDrawerProps {
  open: boolean
  projectId: number
  modules: Array<TestModule>
  defaultModuleId: string | null
  editingCase: TestCase | null
  currentUser: AuthUser | null
  onClose: () => void
  onSaved: (saved?: TestCase) => void
  onSelectCase?: (tc: TestCase) => void
}

function makeEmptyStep(): TestStep {
  return {
    id: `stp_${Math.random().toString(36).slice(2, 10)}`,
    action: '',
    expected: '',
  }
}

export function CaseDrawer({
  open,
  projectId,
  modules,
  defaultModuleId,
  editingCase,
  currentUser,
  onClose,
  onSaved,
  onSelectCase,
}: CaseDrawerProps) {
  const { t } = useLocale()
  const { rendered, state: animState } = useAnimatedPresence(open, 200)
  useBackLayer(open, onClose)

  const [title, setTitle] = useState('')
  const [moduleId, setModuleId] = useState<string>('')
  const [priority, setPriority] = useState<CasePriority>('P1')
  const [caseType, setCaseType] = useState<CaseType>('functional')
  const [preconditions, setPreconditions] = useState('')
  const [steps, setSteps] = useState<Array<TestStep>>([makeEmptyStep()])
  const [tagsText, setTagsText] = useState('')
  const [ownerId, setOwnerId] = useState<number>(currentUser?.userid ?? 1)
  const [ownerName, setOwnerName] = useState<string>(currentUser?.nickname ?? '')
  const [ownerAvatar, setOwnerAvatar] = useState<string>(currentUser?.avatar ?? '')
  const [saving, setSaving] = useState(false)
  const [duplicating, setDuplicating] = useState(false)
  const [dirty, setDirty] = useState(false)
  // 退出动画期间保留最后打开的用例快照，避免标题栏与编号塌陷
  const [retainedCase, setRetainedCase] = useState<TestCase | null>(editingCase)

  useEffect(() => {
    if (!open || !dirty) return
    let disposed = false
    let cleanup: (() => void) | undefined
    void registerBeforeClose('当前用例有未保存的修改，确定离开吗？').then(
      (fn) => {
        if (disposed) fn()
        else cleanup = fn
      },
    )
    return () => {
      disposed = true
      cleanup?.()
    }
  }, [open, dirty])

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!open) return
    setDirty(false)
    setRetainedCase(editingCase)
    if (editingCase) {
      setTitle(editingCase.title)
      setModuleId(editingCase.moduleId ?? '')
      setPriority(editingCase.priority)
      setCaseType(editingCase.caseType)
      setPreconditions(editingCase.preconditions)
      setSteps(
        editingCase.steps.length > 0
          ? editingCase.steps.map((s) => ({ ...s }))
          : [makeEmptyStep()],
      )
      setTagsText(editingCase.tags.join(', '))
      setOwnerId(editingCase.ownerId)
      setOwnerName(editingCase.ownerName)
      setOwnerAvatar(editingCase.ownerAvatar)
    } else {
      setTitle('')
      setModuleId(
        defaultModuleId &&
          defaultModuleId !== 'all' &&
          defaultModuleId !== 'unassigned'
          ? defaultModuleId
          : '',
      )
      setPriority('P1')
      setCaseType('functional')
      setPreconditions('')
      setSteps([makeEmptyStep()])
      setTagsText('')
      setOwnerId(currentUser?.userid ?? 1)
      setOwnerName(currentUser?.nickname ?? '')
      setOwnerAvatar(currentUser?.avatar ?? '')
    }
  }, [open, editingCase, defaultModuleId, currentUser])

  useEffect(() => {
    if (!open || !ownerId || ownerId <= 0 || ownerAvatar) return
    let cancelled = false
    void fetchUserProfileCached(ownerId).then((profile) => {
      if (!cancelled && profile?.avatar) {
        setOwnerAvatar(profile.avatar)
      }
    })
    return () => {
      cancelled = true
    }
  }, [open, ownerId, ownerAvatar])

  if (!rendered) return null
  const displayCase = open ? editingCase : retainedCase

  // 构建带层级前缀的模块下拉选项
  const modById = new Map(modules.map((m) => [m.id, m]))
  const buildPath = (m: TestModule): string => {
    const parts = [m.name]
    let cur = m.parentId ? modById.get(m.parentId) : undefined
    const seen = new Set([m.id])
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id)
      parts.unshift(cur.name)
      cur = cur.parentId ? modById.get(cur.parentId) : undefined
    }
    return parts.join(' / ')
  }

  const moduleOptions = [
    { value: '', label: t('unassignedModule') },
    ...modules.map((m) => ({ value: m.id, label: buildPath(m) })),
  ]

  const priorityOptions = CASE_PRIORITIES.map((p) => ({
    value: p,
    label: p,
  }))

  const typeOptions = CASE_TYPES.map((ct) => ({
    value: ct,
    label: t(`type_${ct}`),
  }))

  function updateStep(index: number, field: 'action' | 'expected', val: string) {
    setDirty(true)
    setSteps((prev) =>
      prev.map((s, idx) => (idx === index ? { ...s, [field]: val } : s)),
    )
  }

  function moveStep(index: number, dir: -1 | 1) {
    const target = index + dir
    if (target < 0 || target >= steps.length) return
    setDirty(true)
    setSteps((prev) => {
      const next = [...prev]
      const [item] = next.splice(index, 1)
      next.splice(target, 0, item)
      return next
    })
  }

  function removeStep(index: number) {
    setDirty(true)
    setSteps((prev) => {
      if (prev.length <= 1) return [makeEmptyStep()]
      return prev.filter((_, idx) => idx !== index)
    })
  }

  async function handlePickOwner() {
    const picked = await pickDooTaskUsers({
      selected: ownerId > 0 ? [ownerId] : [],
      max: 1,
    })
    if (picked && picked.length > 0) {
      setOwnerId(picked[0].userid)
      setOwnerName(picked[0].nickname)
      setOwnerAvatar(picked[0].avatar ?? '')
      setDirty(true)
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim()) {
      await showToast('warning', '请填写用例标题')
      return
    }
    setSaving(true)
    try {
      const tags = tagsText
        .split(/[,，;；]+/)
        .map((s) => s.trim())
        .filter(Boolean)
      const cleanSteps = steps.filter(
        (s) => s.action.trim() || s.expected.trim(),
      )
      const payload = {
        projectId,
        moduleId: moduleId || null,
        title: title.trim(),
        priority,
        caseType,
        preconditions: preconditions.trim(),
        steps: cleanSteps,
        ownerId,
        ownerName,
        ownerAvatar,
        tags,
      }

      if (editingCase) {
        const res = await updateCaseApi(editingCase.id, payload)
        await showToast('success', t('savedSuccess'))
        setDirty(false)
        onSaved(res.testCase)
        onClose()
      } else {
        const res = await createCaseApi(payload)
        await showToast('success', `已创建用例 ${res.testCase.caseCode}`)
        setDirty(false)
        onSaved(res.testCase)
        onClose()
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function handleDuplicate() {
    if (!editingCase) return
    setDuplicating(true)
    try {
      const res = await duplicateCaseApi(editingCase.id)
      await showToast('success', `已复制为 ${res.testCase.caseCode}`)
      onSaved(res.testCase)
      if (onSelectCase) {
        onSelectCase(res.testCase)
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setDuplicating(false)
    }
  }

  async function handleDelete() {
    if (!editingCase) return
    const ok = await confirmAction({
      title: '删除测试用例',
      content: `确定永久删除用例 ${editingCase.caseCode}「${editingCase.title}」吗？历史测试计划快照不受影响。`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteCaseApi(editingCase.id)
      await showToast('success', '用例已删除')
      onSaved()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        data-state={animState}
        onClick={onClose}
        className="th-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        data-state={animState}
        className="th-drawer-panel relative z-10 flex h-full w-full max-w-2xl flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <header className="th-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] transition th-hover-fill"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>

          <div className="flex min-w-0 flex-1 items-center gap-2">
            {displayCase && (
              <span className="shrink-0 rounded-md bg-[var(--fill)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--text-2)]">
                {displayCase.caseCode}
              </span>
            )}
            <h2 className="truncate text-[15px] font-semibold text-[var(--text)]">
              {displayCase ? t('editCase') : t('createCase')}
            </h2>
          </div>

          {displayCase && (
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                disabled={duplicating}
                onClick={handleDuplicate}
                className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] transition th-hover-fill hover:text-[var(--text)]"
                title={t('duplicateCase')}
              >
                <Copy className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t('duplicateCase')}</span>
              </button>
              <button
                type="button"
                onClick={handleDelete}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--danger-soft)] text-[var(--danger-text)] transition hover:opacity-85"
                title={t('delete')}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </header>

        <form
          noValidate
          onInput={() => setDirty(true)}
          onSubmit={handleSave}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
            {/* 基本信息（单一 --block 表面平铺，禁卡片套卡片） */}
            <div className="space-y-3.5">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldTitle')} <span className="text-[var(--danger)]">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={200}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="例如：支付回调重复通知幂等性校验"
                  className="th-input"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="min-w-0">
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {t('fieldModule')}
                  </label>
                  <AppSelect
                    value={moduleId}
                    onValueChange={(v) => {
                      setModuleId(v)
                      setDirty(true)
                    }}
                    options={moduleOptions}
                  />
                </div>
                <div className="min-w-0">
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {t('fieldPriority')}
                  </label>
                  <AppSelect
                    value={priority}
                    onValueChange={(v) => {
                      setPriority(v as CasePriority)
                      setDirty(true)
                    }}
                    options={priorityOptions}
                  />
                </div>
                <div className="min-w-0">
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {t('fieldType')}
                  </label>
                  <AppSelect
                    value={caseType}
                    onValueChange={(v) => {
                      setCaseType(v as CaseType)
                      setDirty(true)
                    }}
                    options={typeOptions}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="min-w-0">
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {t('fieldOwner')}
                  </label>
                  <div className="flex h-10 md:h-8 pointer-coarse:h-10 w-full min-w-0 items-center justify-between gap-1.5 rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] pl-[10px] pr-3">
                    <UserChip
                      userid={ownerId}
                      name={ownerName || `用户#${ownerId}`}
                      avatar={ownerAvatar}
                    />
                    <button
                      type="button"
                      onClick={handlePickOwner}
                      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium text-[var(--primary-text)] transition hover:bg-[var(--primary-soft)]"
                    >
                      <UserPlus className="h-3.5 w-3.5 shrink-0" />
                      <span>{t('pickUser')}</span>
                    </button>
                  </div>
                </div>
                <div className="min-w-0">
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {t('fieldTags')}
                  </label>
                  <input
                    type="text"
                    value={tagsText}
                    onChange={(e) => setTagsText(e.target.value)}
                    placeholder="冒烟, 支付, P0核心"
                    className="th-input"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldPreconditions')}
                </label>
                <textarea
                  rows={2}
                  value={preconditions}
                  onChange={(e) => setPreconditions(e.target.value)}
                  placeholder="账号状态、测试数据准备、前置接口配置等..."
                  className="th-textarea min-h-[64px]"
                />
              </div>
            </div>

            {/* 结构化测试步骤编辑器 */}
            <div className="space-y-3 border-t border-[var(--separator)] pt-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-[var(--text)]">
                    {t('fieldSteps')}
                  </span>
                  <PriorityBadge priority={priority} />
                  <span className="text-xs text-[var(--text-3)]">
                    共 {steps.length} 步
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSteps((prev) => [...prev, makeEmptyStep()])}
                  className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t('addStep')}</span>
                </button>
              </div>

              <div className="space-y-2.5">
                {steps.map((step, idx) => (
                  <div
                    key={step.id}
                    className="rounded-xl bg-[var(--block-2)] p-3"
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1.5 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                        <span>#{idx + 1}</span>
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveStep(idx, -1)}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] transition th-hover-fill disabled:opacity-30"
                          title="上移"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === steps.length - 1}
                          onClick={() => moveStep(idx, 1)}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] transition th-hover-fill disabled:opacity-30"
                          title="下移"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeStep(idx)}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--danger-text)] transition hover:bg-[var(--danger-soft)]"
                          title="删除步骤"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div>
                        <span className="mb-1 block text-[11px] text-[var(--text-3)]">
                          {t('stepAction')}
                        </span>
                        <textarea
                          rows={2}
                          value={step.action}
                          onChange={(e) =>
                            updateStep(idx, 'action', e.target.value)
                          }
                          placeholder="输入具体操作动作..."
                          className="th-textarea min-h-[58px]"
                        />
                      </div>
                      <div>
                        <span className="mb-1 block text-[11px] text-[var(--text-3)]">
                          {t('stepExpected')}
                        </span>
                        <textarea
                          rows={2}
                          value={step.expected}
                          onChange={(e) =>
                            updateStep(idx, 'expected', e.target.value)
                          }
                          placeholder="输入预期页面/接口结果..."
                          className="th-textarea min-h-[58px]"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 底部固定提交栏（避让 --safe-area-bottom） */}
          <footer
            className="flex shrink-0 items-center justify-end gap-2.5 border-t border-[var(--separator)] px-4 pt-3 md:px-5"
            style={{
              paddingBottom: 'calc(20px + var(--safe-area-bottom, 0px))',
            }}
          >
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 pointer-coarse:h-10 items-center justify-center whitespace-nowrap rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill-button)] px-4 text-sm font-medium text-[var(--text)] transition hover:bg-[var(--fill-button-hover)] md:h-8 md:text-[13px]"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-10 pointer-coarse:h-10 items-center justify-center whitespace-nowrap rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-primary px-4 text-sm font-semibold text-primary-foreground transition th-hover-primary disabled:opacity-60 md:h-8 md:text-[13px]"
            >
              {saving ? t('saving') : t('save')}
            </button>
          </footer>
        </form>
      </aside>
    </div>,
    document.body,
  )
}
