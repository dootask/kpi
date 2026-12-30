import { useEffect, useState } from 'react'
import { api } from '@/lib/api'
import { hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { ProcedureItem, SiteInfo } from '@/lib/types'
import { AppSelect } from './AppSelect'
import {
  FieldLabel,
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
} from './CommonUI'

export interface CreateDrawerProps {
  open: boolean
  mode: 'procedure' | 'run' | 'schedule'
  procedures: ProcedureItem[]
  sites: SiteInfo[]
  defaultVersionId?: string
  onClose: () => void
  onCreated: (result?: { versionId?: string; runId?: string }) => void
}

export default function CreateProcedureDrawer({
  open,
  mode,
  procedures,
  sites,
  defaultVersionId,
  onClose,
  onCreated,
}: CreateDrawerProps) {
  const { lang, t } = useI18n()
  const [busy, setBusy] = useState(false)

  // Procedure draft form
  const [code, setCode] = useState('')
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState('食品安全')
  const [description, setDescription] = useState('')
  const [wikiRef, setWikiRef] = useState('')

  // Run / Schedule form
  const [versionId, setVersionId] = useState('')
  const [procedureId, setProcedureId] = useState('')
  const [siteId, setSiteId] = useState('site-hq')
  const [businessDate, setBusinessDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  )
  const [recurrence, setRecurrence] = useState('daily')
  const [triggerTime, setTriggerTime] = useState('06:30')

  const executableVersions = procedures.flatMap((p) =>
    (p.versions || [])
      .filter((v) => v.status === 'effective' || v.status === 'superseded')
      .map((v) => ({
        value: v.id,
        label: `${p.code} v${v.versionNo} · ${p.title} (${v.status === 'effective' ? (lang === 'zh' ? '当前生效' : 'Effective') : lang === 'zh' ? '历史旧版' : 'Superseded'})`,
      })),
  )

  useEffect(() => {
    if (!open) return
    if (defaultVersionId) {
      setVersionId(defaultVersionId)
    } else if (executableVersions.length > 0 && !versionId) {
      setVersionId(executableVersions[0].value)
    }
    if (procedures.length > 0 && !procedureId) {
      setProcedureId(procedures[0].id)
    }
    if (sites.length > 0 && !siteId) {
      setSiteId(sites[0].id)
    }
  }, [open, defaultVersionId, procedures.length, sites.length])

  async function handleSubmit() {
    setBusy(true)
    try {
      if (mode === 'procedure') {
        if (!code.trim() || !title.trim()) {
          await hostToast(
            'warning',
            lang === 'zh' ? '请填写作业编号与名称' : 'Code and title required',
          )
          return
        }
        const res = await api.createProcedure({
          code: code.trim(),
          title: title.trim(),
          category,
          description: description.trim(),
          wikiRef: wikiRef.trim(),
        })
        await hostToast(
          'success',
          lang === 'zh' ? '已创建作业草稿' : 'Procedure draft created',
        )
        setCode('')
        setTitle('')
        setDescription('')
        setWikiRef('')
        onClose()
        onCreated({ versionId: res.initialVersion.id })
      } else if (mode === 'run') {
        if (!versionId) {
          await hostToast(
            'warning',
            lang === 'zh' ? '请选择生效作业版本' : 'Select an SOP version',
          )
          return
        }
        const res = await api.createRun({
          versionId,
          siteId,
          businessDate,
          timezone: 'Asia/Shanghai',
        })
        await hostToast(
          res.startBlockers.length > 0 ? 'warning' : 'success',
          res.startBlockers.length > 0
            ? lang === 'zh'
              ? `已建单（待就绪），存在 ${res.startBlockers.length} 项签收/岗位阻断`
              : `Run planned with ${res.startBlockers.length} start blocker(s)`
            : lang === 'zh'
              ? '执行单已就绪，可立即开工'
              : 'Run ready to start',
        )
        onClose()
        onCreated({ runId: res.run.id })
      } else {
        if (!procedureId) return
        await api.createSchedule({
          procedureId,
          siteId,
          timezone: 'Asia/Shanghai',
          recurrence,
          triggerTime,
        })
        await hostToast(
          'success',
          lang === 'zh' ? '周期执行计划已创建' : 'Schedule created',
        )
        onClose()
        onCreated()
      }
    } catch (e) {
      await hostToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const drawerTitle =
    mode === 'procedure'
      ? t('newProcedure')
      : mode === 'run'
        ? t('launchRun')
        : lang === 'zh'
          ? '新建周期计划'
          : 'New Recurring Schedule'

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={drawerTitle}
      subtitle={
        mode === 'run'
          ? lang === 'zh'
            ? '绑定精确不可变版本并冻结站点岗位快照'
            : 'Binds exact immutable version and site role snapshot'
          : undefined
      }
      widthClass="md:w-[520px]"
      footer={
        <>
          <SecondaryButton onClick={onClose} disabled={busy}>
            {t('cancel')}
          </SecondaryButton>
          <PrimaryButton onClick={handleSubmit} disabled={busy}>
            {busy ? t('loading') : t('confirm')}
          </PrimaryButton>
        </>
      }
    >
      {mode === 'procedure' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel required>
                {lang === 'zh' ? '作业编号' : 'Procedure Code'}
              </FieldLabel>
              <input
                className="sop-input"
                placeholder="SOP-KD-004"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel>{lang === 'zh' ? '分类' : 'Category'}</FieldLabel>
              <AppSelect
                value={category}
                onValueChange={setCategory}
                options={[
                  { value: '食品安全', label: lang === 'zh' ? '食品安全' : 'Food Safety' },
                  { value: '门店运营', label: lang === 'zh' ? '门店运营' : 'Store Ops' },
                  { value: '生产换线', label: lang === 'zh' ? '生产换线' : 'Changeover' },
                  { value: '班次交接', label: lang === 'zh' ? '班次交接' : 'Shift Handoff' },
                ]}
              />
            </div>
          </div>
          <div>
            <FieldLabel required>
              {lang === 'zh' ? '作业名称' : 'Procedure Title'}
            </FieldLabel>
            <input
              className="sop-input"
              placeholder={lang === 'zh' ? '如：早班饮品备料操作' : 'e.g. Morning Beverage Prep'}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel>
              {lang === 'zh' ? '关联知识页引用（可选）' : 'Knowledge Page Reference (Optional)'}
            </FieldLabel>
            <input
              className="sop-input"
              placeholder="wiki://food-safety/prep-guide"
              value={wikiRef}
              onChange={(e) => setWikiRef(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel>{lang === 'zh' ? '适用范围与说明' : 'Scope & Description'}</FieldLabel>
            <textarea
              className="sop-textarea"
              placeholder={
                lang === 'zh'
                  ? '说明适用门店、班次及关键控制点...'
                  : 'Describe applicable sites, shifts, and critical control points...'
              }
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </div>
      ) : mode === 'run' ? (
        <div className="space-y-4">
          <div>
            <FieldLabel required>
              {lang === 'zh' ? '绑定作业版本（不可变）' : 'SOP Version (Immutable)'}
            </FieldLabel>
            <AppSelect
              value={versionId}
              onValueChange={setVersionId}
              options={executableVersions}
              placeholder={lang === 'zh' ? '选择版本' : 'Select version'}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel required>{lang === 'zh' ? '执行站点' : 'Site'}</FieldLabel>
              <AppSelect
                value={siteId}
                onValueChange={setSiteId}
                options={sites.map((s) => ({ value: s.id, label: s.name }))}
              />
            </div>
            <div className="min-w-0">
              <FieldLabel required>
                {lang === 'zh' ? '业务日期' : 'Business Date'}
              </FieldLabel>
              <input
                type="date"
                className="sop-input"
                value={businessDate}
                onChange={(e) => setBusinessDate(e.target.value)}
              />
            </div>
          </div>
          <div className="rounded-xl bg-[var(--fill)] p-3 text-xs text-[var(--text-2)]">
            {lang === 'zh'
              ? '系统将自动按站点当前在岗人员生成岗位快照，并校验所有必需岗位是否已本人签收该精确版本；若有人未签收，执行单将保持「待就绪」并阻断开工，直到本人完成签收或完成代岗转派。'
              : 'Automatically snapshots active site role assignments and checks personal acknowledgements on the exact version. Missing acks keep the run in Planned state and block start.'}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <FieldLabel required>{lang === 'zh' ? '标准作业' : 'Procedure'}</FieldLabel>
            <AppSelect
              value={procedureId}
              onValueChange={setProcedureId}
              options={procedures.map((p) => ({
                value: p.id,
                label: `${p.code} · ${p.title}`,
              }))}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel required>{lang === 'zh' ? '站点' : 'Site'}</FieldLabel>
              <AppSelect
                value={siteId}
                onValueChange={setSiteId}
                options={sites.map((s) => ({ value: s.id, label: s.name }))}
              />
            </div>
            <div>
              <FieldLabel required>{lang === 'zh' ? '频率' : 'Recurrence'}</FieldLabel>
              <AppSelect
                value={recurrence}
                onValueChange={setRecurrence}
                options={[
                  { value: 'daily', label: lang === 'zh' ? '每日' : 'Daily' },
                  { value: 'shift', label: lang === 'zh' ? '按班次' : 'Per Shift' },
                  { value: 'weekly', label: lang === 'zh' ? '每周' : 'Weekly' },
                ]}
              />
            </div>
          </div>
          <div className="min-w-0">
            <FieldLabel required>
              {lang === 'zh' ? '触发时间 (Asia/Shanghai)' : 'Trigger Time (Asia/Shanghai)'}
            </FieldLabel>
            <input
              type="time"
              className="sop-input"
              value={triggerTime}
              onChange={(e) => setTriggerTime(e.target.value)}
            />
          </div>
        </div>
      )}
    </RightDrawer>
  )
}
