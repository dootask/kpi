import { useEffect, useMemo, useState } from 'react'
import {
  Bookmark,
  Globe,
  Lock,
  Pencil,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { AppSelect } from '@/components/AppSelect'
import { useI18n } from '@/lib/i18n'
import { TOOLS, TOOLS_BY_ID } from '@/lib/tools-registry'
import { createPreset, deletePreset, updatePreset } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import type { AuthUser, PresetRecord, ToolId } from '@/lib/types'

export interface PresetsDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  currentToolId: string | null
  currentUser: AuthUser | null
  presets: Array<PresetRecord>
  draftCreate?: {
    toolId: string
    payload: Record<string, unknown>
  } | null
  onRefresh: () => Promise<void>
  onApplyPreset: (preset: PresetRecord) => void
}

export function PresetsDrawer({
  open,
  onOpenChange,
  currentToolId,
  currentUser,
  presets,
  draftCreate,
  onRefresh,
  onApplyPreset,
}: PresetsDrawerProps) {
  const { locale, t } = useI18n()
  const [mode, setMode] = useState<'list' | 'form'>('list')
  const [scope, setScope] = useState<'all' | 'mine' | 'team'>('all')
  const [toolFilter, setToolFilter] = useState<string>('')
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<PresetRecord | null>(null)

  // Form fields
  const [formToolId, setFormToolId] = useState<string>('regex-tester')
  const [formName, setFormName] = useState('')
  const [formDesc, setFormDesc] = useState('')
  const [formVisibility, setFormVisibility] = useState<'private' | 'team'>('private')
  const [formTags, setFormTags] = useState('')
  const [formPayloadText, setFormPayloadText] = useState('{}')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (draftCreate) {
      setMode('form')
      setEditing(null)
      setFormToolId(draftCreate.toolId)
      const toolDef = TOOLS_BY_ID[draftCreate.toolId as ToolId]
      const baseTitle =
        draftCreate.toolId === 'pipeline-workbench'
          ? t('链式管道配方', 'Pipeline Recipe')
          : toolDef
            ? `${locale === 'zh' ? toolDef.nameZh : toolDef.nameEn} ${t('预设', 'Preset')}`
            : ''
      setFormName(baseTitle)
      setFormDesc('')
      setFormVisibility('team')
      setFormTags('')
      setFormPayloadText(JSON.stringify(draftCreate.payload, null, 2))
    } else {
      setMode('list')
      setEditing(null)
      setToolFilter(currentToolId ?? '')
    }
  }, [open, draftCreate, currentToolId, locale, t])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return presets.filter((p) => {
      if (toolFilter && p.toolId !== toolFilter) return false
      if (scope === 'mine' && currentUser && p.createdBy !== currentUser.userid) {
        return false
      }
      if (scope === 'team' && p.visibility !== 'team') return false
      if (q) {
        const hit =
          p.name.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.toolId.toLowerCase().includes(q) ||
          p.tags.some((tg) => tg.toLowerCase().includes(q))
        if (!hit) return false
      }
      return true
    })
  }, [presets, toolFilter, scope, search, currentUser])

  const toolOptions = useMemo(
    () => [
      { value: '', label: t('全部工具', 'All Tools') },
      { value: 'pipeline-workbench', label: t('链式管道工作台', 'Pipeline Workbench') },
      ...TOOLS.map((item) => ({
        value: item.id,
        label: locale === 'zh' ? item.nameZh : item.nameEn,
      })),
    ],
    [locale, t],
  )

  const formToolOptions = useMemo(
    () => [
      { value: 'pipeline-workbench', label: t('链式管道工作台', 'Pipeline Workbench') },
      ...TOOLS.map((item) => ({
        value: item.id,
        label: locale === 'zh' ? item.nameZh : item.nameEn,
      })),
    ],
    [locale, t],
  )

  const startCreateBlank = () => {
    setEditing(null)
    setFormToolId(currentToolId ?? 'regex-tester')
    setFormName('')
    setFormDesc('')
    setFormVisibility('team')
    setFormTags('')
    setFormPayloadText('{\n  \n}')
    setMode('form')
  }

  const startEdit = (preset: PresetRecord) => {
    setEditing(preset)
    setFormToolId(preset.toolId)
    setFormName(preset.name)
    setFormDesc(preset.description)
    setFormVisibility(preset.visibility)
    setFormTags(preset.tags.join(', '))
    setFormPayloadText(JSON.stringify(preset.payload, null, 2))
    setMode('form')
  }

  const handleSave = async () => {
    if (!formName.trim()) {
      void showToast('warning', t('请填写预设名称', 'Please enter a preset name'))
      return
    }
    let parsedPayload: Record<string, unknown>
    try {
      const val = JSON.parse(formPayloadText || '{}')
      if (!val || typeof val !== 'object' || Array.isArray(val)) {
        throw new Error('Must be JSON object')
      }
      parsedPayload = val as Record<string, unknown>
    } catch {
      void showToast(
        'error',
        t('配置参数必须是有效的 JSON 对象', 'Payload must be a valid JSON object'),
      )
      return
    }

    const tags = formTags
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean)

    setSaving(true)
    try {
      if (editing) {
        await updatePreset(editing.id, {
          name: formName.trim(),
          description: formDesc.trim(),
          visibility: formVisibility,
          tags,
          payload: parsedPayload,
        })
        void showToast('success', t('预设已更新', 'Preset updated'))
      } else {
        await createPreset({
          toolId: formToolId,
          name: formName.trim(),
          description: formDesc.trim(),
          visibility: formVisibility,
          tags,
          payload: parsedPayload,
        })
        void showToast('success', t('预设已保存', 'Preset saved'))
      }
      await onRefresh()
      setMode('list')
      setEditing(null)
    } catch (e) {
      void showToast('error', (e as Error).message || t('保存失败', 'Failed to save'))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (preset: PresetRecord) => {
    const ok = await confirmAction({
      title: t('删除预设', 'Delete Preset'),
      content: t(
        `确定删除预设「${preset.name}」吗？此操作不可撤销。`,
        `Delete preset "${preset.name}"? This action cannot be undone.`,
      ),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deletePreset(preset.id)
      void showToast('success', t('预设已删除', 'Preset deleted'))
      await onRefresh()
    } catch (e) {
      void showToast('error', (e as Error).message || t('删除失败', 'Failed to delete'))
    }
  }

  const canManage = (preset: PresetRecord) => {
    if (!currentUser) return false
    if (preset.isBuiltin) return currentUser.isAdmin
    return preset.createdBy === currentUser.userid || currentUser.isAdmin
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={
        mode === 'form'
          ? editing
            ? t('编辑预设', 'Edit Preset')
            : t('新建预设', 'Save Preset')
          : t('自定义预设', 'Custom Presets')
      }
      description={
        mode === 'list'
          ? t(
              '保存常用正则、Cron、配色与参数模板，支持团队共享或个人私有',
              'Save reusable regex, Cron, color, or config templates for yourself or your team',
            )
          : undefined
      }
      footer={
        mode === 'form' ? (
          <>
            <button
              type="button"
              onClick={() => setMode('list')}
              className="inline-flex h-10 md:h-8 shrink-0 items-center whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] tb-hover-fill transition-colors"
            >
              {t('返回列表', 'Back')}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex h-10 md:h-8 shrink-0 items-center whitespace-nowrap rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white tb-hover-primary transition-colors disabled:opacity-50"
            >
              {saving ? t('保存中...', 'Saving...') : t('保存预设', 'Save Preset')}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={startCreateBlank}
            className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white tb-hover-primary transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('新建预设', 'New Preset')}</span>
          </button>
        )
      }
    >
      {mode === 'list' ? (
        <div className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('搜索预设名称、标签...', 'Search presets...')}
                className="tb-input pl-9"
              />
            </div>
            <div className="sm:w-44">
              <AppSelect
                value={toolFilter}
                onValueChange={setToolFilter}
                options={toolOptions}
              />
            </div>
          </div>

          <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
            {(
              [
                ['all', t('全部', 'All')],
                ['team', t('团队共享', 'Team')],
                ['mine', t('我创建的', 'Mine')],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setScope(val)}
                className={`h-[28px] shrink-0 whitespace-nowrap rounded-[10px] px-3 text-xs font-medium transition-colors ${
                  scope === val
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={
                  scope === val
                    ? { boxShadow: 'var(--segment-shadow)' }
                    : undefined
                }
              >
                {label}
              </button>
            ))}
          </div>

          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <Bookmark className="mb-2 h-8 w-8 text-[var(--text-4)]" />
              <p className="text-sm text-[var(--text-2)]">
                {t('暂无匹配的预设', 'No presets found')}
              </p>
              <p className="mt-1 text-xs text-[var(--text-3)]">
                {t(
                  '在任意工具工作区点击「存为预设」即可快速沉淀模板',
                  'Click "Save Preset" inside any tool to store reusable configs',
                )}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--separator)]">
              {filtered.map((preset) => {
                const toolDef = TOOLS_BY_ID[preset.toolId as ToolId]
                const toolLabel =
                  preset.toolId === 'pipeline-workbench'
                    ? t('链式管道', 'Pipeline')
                    : toolDef
                      ? locale === 'zh'
                        ? toolDef.nameZh
                        : toolDef.nameEn
                      : preset.toolId
                return (
                  <div
                    key={preset.id}
                    className="flex flex-col gap-2 py-3.5 first:pt-1"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-medium text-[var(--text)]">
                            {preset.name}
                          </span>
                          {preset.isBuiltin && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                              <Sparkles className="h-2.5 w-2.5" />
                              {t('预置', 'Built-in')}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]">
                            {preset.visibility === 'team' ? (
                              <Globe className="h-2.5 w-2.5" />
                            ) : (
                              <Lock className="h-2.5 w-2.5" />
                            )}
                            {preset.visibility === 'team'
                              ? t('团队', 'Team')
                              : t('私有', 'Private')}
                          </span>
                        </div>
                        {preset.description && (
                          <p className="mt-1 text-xs text-[var(--text-2)]">
                            {preset.description}
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            onApplyPreset(preset)
                            onOpenChange(false)
                          }}
                          className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] transition-colors hover:opacity-90"
                        >
                          <Play className="h-3 w-3" />
                          <span>{t('载入', 'Apply')}</span>
                        </button>
                        {canManage(preset) && (
                          <>
                            <button
                              type="button"
                              onClick={() => startEdit(preset)}
                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] tb-hover-fill hover:text-[var(--text)]"
                              title={t('编辑', 'Edit')}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDelete(preset)}
                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                              title={t('删除', 'Delete')}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-3)]">
                      <span>{toolLabel}</span>
                      {preset.createdByName && <span>{preset.createdByName}</span>}
                      {preset.tags.map((tg) => (
                        <span
                          key={tg}
                          className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[var(--text-2)]"
                        >
                          #{tg}
                        </span>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('所属工具', 'Target Tool')}
            </label>
            <AppSelect
              value={formToolId}
              onValueChange={setFormToolId}
              options={formToolOptions}
              disabled={Boolean(editing)}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('预设名称', 'Preset Name')} *
            </label>
            <input
              type="text"
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder={t('例如：常用邮箱与手机号正则', 'e.g. Email & Phone Regex')}
              className="tb-input"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('说明', 'Description')}
            </label>
            <input
              type="text"
              value={formDesc}
              onChange={(e) => setFormDesc(e.target.value)}
              placeholder={t('简要描述使用场景', 'Brief note on when to use this preset')}
              className="tb-input"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('可见范围', 'Visibility')}
              </label>
              <AppSelect
                value={formVisibility}
                onValueChange={(v) => setFormVisibility(v as 'private' | 'team')}
                options={[
                  { value: 'team', label: t('团队共享（全员可用）', 'Team Shared') },
                  { value: 'private', label: t('仅个人私有', 'Private Only') },
                ]}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('标签（逗号分隔）', 'Tags (comma separated)')}
              </label>
              <input
                type="text"
                value={formTags}
                onChange={(e) => setFormTags(e.target.value)}
                placeholder={t('正则, 运维', 'regex, ops')}
                className="tb-input"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('参数配置 JSON', 'Configuration Payload (JSON)')}
            </label>
            <textarea
              rows={8}
              value={formPayloadText}
              onChange={(e) => setFormPayloadText(e.target.value)}
              className="tb-textarea font-mono text-xs"
            />
          </div>
        </div>
      )}
    </Drawer>
  )
}
