import { useEffect, useState } from 'react'
import { Loader2, MessageSquare, Users } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { pickGroupSafe, pickUsersSafe, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Channel, Department } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export function ChannelDrawer({
  open,
  onOpenChange,
  editing,
  departments,
  isAdmin,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  editing: Channel | null
  departments: Department[]
  isAdmin: boolean
  onSaved: () => void
}) {
  const { t, locale } = useI18n()
  const displayEditing = useFrozenSnapshot(editing, open)

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [visibility, setVisibility] = useState<'team' | 'department' | 'personal'>('team')
  const [departmentId, setDepartmentId] = useState('0')
  const [editorIds, setEditorIds] = useState<number[]>([])
  const [targetGroupId, setTargetGroupId] = useState(0)
  const [targetGroupName, setTargetGroupName] = useState('')
  const [quietStart, setQuietStart] = useState('22:00')
  const [quietEnd, setQuietEnd] = useState('08:00')
  const [timezone, setTimezone] = useState('Asia/Shanghai')
  const [maxDaily, setMaxDaily] = useState('20')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (editing) {
      setName(editing.name)
      setDescription(editing.description)
      setVisibility(editing.visibility)
      setDepartmentId(String(editing.department_id || 0))
      setEditorIds(editing.editor_ids || [])
      setTargetGroupId(editing.target_group_id || 0)
      setTargetGroupName(editing.target_group_name || '')
      setQuietStart(editing.quiet_start || '22:00')
      setQuietEnd(editing.quiet_end || '08:00')
      setTimezone(editing.timezone || 'Asia/Shanghai')
      setMaxDaily(String(editing.max_pushes_per_day || 20))
    } else {
      setName('')
      setDescription('')
      setVisibility(isAdmin ? 'team' : 'personal')
      setDepartmentId('0')
      setEditorIds([])
      setTargetGroupId(0)
      setTargetGroupName('')
      setQuietStart('22:00')
      setQuietEnd('08:00')
      setTimezone('Asia/Shanghai')
      setMaxDaily('20')
    }
  }, [open, editing, isAdmin])

  const pickEditors = async () => {
    const res = await pickUsersSafe({
      selected: editorIds,
      max: 10,
      title: locale === 'zh' ? '选择频道编辑' : 'Select Channel Editors',
    })
    if (res.status === 'picked') {
      setEditorIds(res.users.map((u) => u.userid))
    } else if (res.status === 'standalone') {
      void showToast('info', t('standaloneBanner'))
    }
  }

  const pickGroup = async () => {
    const res = await pickGroupSafe({
      selected: targetGroupId ? [targetGroupId] : [],
      title: locale === 'zh' ? '选择默认推送群' : 'Select Default Push Group',
    })
    if (res.status === 'picked') {
      setTargetGroupId(res.group?.id ?? 0)
      setTargetGroupName(res.group?.name ?? '')
    } else if (res.status === 'standalone') {
      void showToast('info', t('standaloneBanner'))
    }
  }

  const handleSave = async () => {
    if (!name.trim()) {
      void showToast('warning', locale === 'zh' ? '请填写频道名称' : 'Channel name is required')
      return
    }
    setSaving(true)
    try {
      const dept = departments.find((d) => String(d.id) === departmentId)
      const payload = {
        name: name.trim(),
        description: description.trim(),
        visibility,
        department_id: visibility === 'department' ? Number(departmentId) || 0 : 0,
        department_name: visibility === 'department' ? dept?.name ?? '' : '',
        editor_ids: editorIds,
        target_group_id: targetGroupId,
        target_group_name: targetGroupName,
        quiet_start: quietStart,
        quiet_end: quietEnd,
        timezone,
        max_pushes_per_day: Number(maxDaily) || 20,
      }
      if (editing) {
        await api.updateChannel(editing.id, payload)
        void showToast('success', locale === 'zh' ? '频道已更新' : 'Channel updated')
      } else {
        await api.createChannel(payload)
        void showToast('success', locale === 'zh' ? '频道已创建' : 'Channel created')
      }
      onOpenChange(false)
      onSaved()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={
        displayEditing
          ? locale === 'zh'
            ? '编辑频道'
            : 'Edit Channel'
          : t('addChannel')
      }
      footer={
        <>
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
      <div className="space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '频道名称 *' : 'Channel Name *'}
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={locale === 'zh' ? '例如：AI 与云原生前沿' : 'e.g. Cloud & AI Radar'}
            className="fd-input"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '简介说明' : 'Description'}
          </label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            className="fd-textarea"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '频道范围' : 'Visibility'}
            </label>
            <AppSelect
              value={visibility}
              disabled={Boolean(displayEditing)}
              onValueChange={(v) => setVisibility(v as 'team' | 'department' | 'personal')}
              options={[
                ...(isAdmin
                  ? [
                      { value: 'team', label: t('channelVisibilityTeam') },
                      { value: 'department', label: t('channelVisibilityDept') },
                    ]
                  : []),
                { value: 'personal', label: t('channelVisibilityPersonal') },
              ]}
            />
          </div>
          {visibility === 'department' && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '限定部门' : 'Department'}
              </label>
              <AppSelect
                value={departmentId}
                onValueChange={setDepartmentId}
                options={[
                  { value: '0', label: locale === 'zh' ? '不限部门' : 'All Departments' },
                  ...departments.map((d) => ({
                    value: String(d.id),
                    label: `${'　'.repeat(Math.min(d.level, 3))}${d.name}`,
                  })),
                ]}
              />
            </div>
          )}
        </div>

        {visibility !== 'personal' && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '频道编辑' : 'Editors'}
              </label>
              <button
                type="button"
                onClick={() => void pickEditors()}
                className="inline-flex h-10 md:h-8 w-full items-center gap-2 rounded-[10px] md:rounded-lg bg-[var(--fill)] px-3 text-xs text-[var(--text)] fd-hover-fill"
              >
                <Users className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
                <span className="min-w-0 flex-1 truncate text-left">
                  {editorIds.length > 0
                    ? locale === 'zh'
                      ? `已选 ${editorIds.length} 名编辑`
                      : `${editorIds.length} editors selected`
                    : locale === 'zh'
                      ? '选择频道编辑'
                      : 'Select editors'}
                </span>
              </button>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '默认摘要推送群' : 'Default Target Group'}
              </label>
              <button
                type="button"
                onClick={() => void pickGroup()}
                className="inline-flex h-10 md:h-8 w-full items-center gap-2 rounded-[10px] md:rounded-lg bg-[var(--fill)] px-3 text-xs text-[var(--text)] fd-hover-fill"
              >
                <MessageSquare className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
                <span className="min-w-0 flex-1 truncate text-left">
                  {targetGroupName ||
                    (locale === 'zh' ? '选择群聊（仅发摘要与原链）' : 'Select group')}
                </span>
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '静默开始' : 'Quiet Start'}
            </label>
            <input
              type="time"
              value={quietStart}
              onChange={(e) => setQuietStart(e.target.value)}
              className="fd-input"
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '静默结束' : 'Quiet End'}
            </label>
            <input
              type="time"
              value={quietEnd}
              onChange={(e) => setQuietEnd(e.target.value)}
              className="fd-input"
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '每群日上限' : 'Daily Cap'}
            </label>
            <input
              type="number"
              min={1}
              max={200}
              value={maxDaily}
              onChange={(e) => setMaxDaily(e.target.value)}
              className="fd-input tabular-nums"
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '时区' : 'Timezone'}
            </label>
            <AppSelect
              value={timezone}
              onValueChange={setTimezone}
              options={[
                { value: 'Asia/Shanghai', label: 'Asia/Shanghai' },
                { value: 'UTC', label: 'UTC' },
                { value: 'America/New_York', label: 'America/New_York' },
                { value: 'Europe/London', label: 'Europe/London' },
              ]}
            />
          </div>
        </div>
      </div>
    </Drawer>
  )
}
