import { useState } from 'react'
import { createSubmittal } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Discipline, SubmittalDetail, SubmittalType } from '@/lib/types'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'

interface Props {
  open: boolean
  onClose: () => void
  onCreated: (detail: SubmittalDetail) => void
  projects: string[]
}

const TEMPLATES: Array<{
  labelZh: string
  labelEn: string
  submittalType: SubmittalType
  discipline: Discipline
  specSection: string
  drawingRef: string
}> = [
  {
    labelZh: '防火门样品模板',
    labelEn: 'Fire Door Sample',
    submittalType: 'sample',
    discipline: 'architecture',
    specSection: 'GB 12955-2008 §5.3',
    drawingRef: 'A-104 Rev.B',
  },
  {
    labelZh: '机电设备选型模板',
    labelEn: 'MEP Equipment',
    submittalType: 'equipment',
    discipline: 'mep',
    specSection: 'GB 50736-2012 §8.2',
    drawingRef: 'M-302 Rev.A',
  },
  {
    labelZh: '施工方案模板',
    labelEn: 'Construction Plan',
    submittalType: 'plan',
    discipline: 'structure',
    specSection: 'GB 50007-2011 §6.8',
    drawingRef: 'S-009 Rev.B',
  },
  {
    labelZh: '深化图模板',
    labelEn: 'Shop Drawing',
    submittalType: 'shop_drawing',
    discipline: 'fire',
    specSection: 'GB 50898-2013 §3.4',
    drawingRef: 'FP-B1-08 Rev.A',
  },
]

export default function CreateSubmittalDrawer({
  open,
  onClose,
  onCreated,
  projects,
}: Props) {
  const { locale, t } = useI18n()
  const [submitting, setSubmitting] = useState(false)
  const [title, setTitle] = useState('')
  const [projectCode, setProjectCode] = useState('TH-2026')
  const [projectName, setProjectName] = useState(projects[0] || '天河智谷二期')
  const [submittalType, setSubmittalType] = useState<SubmittalType>('sample')
  const [discipline, setDiscipline] = useState<Discipline>('architecture')
  const [specSection, setSpecSection] = useState('')
  const [specification, setSpecification] = useState('')
  const [supplier, setSupplier] = useState('')
  const [drawingRef, setDrawingRef] = useState('')
  const [drawingStatus, setDrawingStatus] = useState<'active' | 'superseded'>('active')
  const [applicableZones, setApplicableZones] = useState('')
  const [plannedUseDate, setPlannedUseDate] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [deviationNotes, setDeviationNotes] = useState('')
  const [externalRefSystem, setExternalRefSystem] = useState('')
  const [externalRefNo, setExternalRefNo] = useState('')

  const applyTemplate = (tpl: (typeof TEMPLATES)[number]) => {
    setSubmittalType(tpl.submittalType)
    setDiscipline(tpl.discipline)
    setSpecSection(tpl.specSection)
    setDrawingRef(tpl.drawingRef)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) {
      await showToast('warning', locale === 'zh' ? '请填写报审名称' : 'Title is required')
      return
    }
    if (!projectName.trim()) {
      await showToast('warning', locale === 'zh' ? '请填写项目名称' : 'Project name is required')
      return
    }
    setSubmitting(true)
    try {
      const detail = await createSubmittal({
        title: title.trim(),
        projectCode: projectCode.trim() || 'TH-2026',
        projectName: projectName.trim(),
        submittalType,
        discipline,
        specSection: specSection.trim(),
        specification: specification.trim(),
        supplier: supplier.trim(),
        drawingRef: drawingRef.trim(),
        drawingStatus,
        applicableZones: applicableZones.trim(),
        plannedUseDate,
        dueDate,
        deviationNotes: deviationNotes.trim(),
        externalRefSystem: externalRefSystem.trim(),
        externalRefNo: externalRefNo.trim(),
      })
      await showToast(
        'success',
        locale === 'zh'
          ? `已创建报审 ${detail.submittal.submittalNo} (R1)`
          : `Created ${detail.submittal.submittalNo} (R1)`,
      )
      setTitle('')
      setSpecification('')
      setDeviationNotes('')
      onCreated(detail)
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  const typeOpts = [
    { value: 'material', label: t('type_material') },
    { value: 'equipment', label: t('type_equipment') },
    { value: 'sample', label: t('type_sample') },
    { value: 'plan', label: t('type_plan') },
    { value: 'shop_drawing', label: t('type_shop_drawing') },
    { value: 'method_statement', label: t('type_method_statement') },
  ]
  const discOpts = [
    { value: 'architecture', label: t('disc_architecture') },
    { value: 'structure', label: t('disc_structure') },
    { value: 'mep', label: t('disc_mep') },
    { value: 'fire', label: t('disc_fire') },
    { value: 'facade', label: t('disc_facade') },
    { value: 'landscape', label: t('disc_landscape') },
    { value: 'civil', label: t('disc_civil') },
  ]

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={t('newSubmittal')}
      subtitle={
        locale === 'zh'
          ? '新建 R1 报审草稿并绑定项目、专业、图纸版本与适用区域'
          : 'Create R1 draft bound to project, discipline, drawing revision, and zones'
      }
      widthClass="md:w-[580px]"
      footer={
        <>
          <button type="button" onClick={onClose} className="sub-btn-secondary">
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="create-submittal-form"
            disabled={submitting}
            className="sub-btn-primary"
          >
            {submitting ? t('loading') : t('save')}
          </button>
        </>
      }
    >
      <form id="create-submittal-form" onSubmit={handleSubmit} className="space-y-4">
        <div>
          <div className="mb-1.5 text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '快速套用报审模板' : 'Quick Templates'}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {TEMPLATES.map((tpl) => (
              <button
                key={tpl.labelEn}
                type="button"
                onClick={() => applyTemplate(tpl)}
                className="rounded-lg bg-[var(--fill)] px-2.5 py-1 text-xs font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--primary-soft)] hover:text-[var(--primary-text)]"
              >
                {locale === 'zh' ? tpl.labelZh : tpl.labelEn}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '报审名称 *' : 'Title *'}
          </label>
          <input
            className="sub-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={
              locale === 'zh'
                ? '例如：甲级钢质防火门样品报审'
                : 'e.g. Class A Steel Fire Door Sample Submittal'
            }
            required
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '项目名称 *' : 'Project Name *'}
            </label>
            <input
              className="sub-input"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              placeholder="天河智谷二期"
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '项目编号' : 'Project Code'}
            </label>
            <input
              className="sub-input"
              value={projectCode}
              onChange={(e) => setProjectCode(e.target.value)}
              placeholder="TH-2026"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '报审类型 *' : 'Submittal Type *'}
            </label>
            <AppSelect
              value={submittalType}
              onValueChange={(v) => setSubmittalType(v as SubmittalType)}
              options={typeOpts}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '工程专业 *' : 'Discipline *'}
            </label>
            <AppSelect
              value={discipline}
              onValueChange={(v) => setDiscipline(v as Discipline)}
              options={discOpts}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '适用图纸及版本' : 'Drawing Ref & Rev'}
            </label>
            <input
              className="sub-input"
              value={drawingRef}
              onChange={(e) => setDrawingRef(e.target.value)}
              placeholder="A-104 Rev.B"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '图纸状态' : 'Drawing Status'}
            </label>
            <AppSelect
              value={drawingStatus}
              onValueChange={(v) => setDrawingStatus(v as 'active' | 'superseded')}
              options={[
                { value: 'active', label: locale === 'zh' ? '有效图纸' : 'Active Drawing' },
                { value: 'superseded', label: locale === 'zh' ? '已废止图纸（预检拦截）' : 'Superseded (Precheck Warning)' },
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '适用楼栋/区域' : 'Applicable Zones'}
            </label>
            <input
              className="sub-input"
              value={applicableZones}
              onChange={(e) => setApplicableZones(e.target.value)}
              placeholder="A1/A2 楼"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '规范条款' : 'Spec Section'}
            </label>
            <input
              className="sub-input"
              value={specSection}
              onChange={(e) => setSpecSection(e.target.value)}
              placeholder="GB 12955-2008 §5.3"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '供货商/分包商' : 'Supplier / Contractor'}
            </label>
            <input
              className="sub-input"
              value={supplier}
              onChange={(e) => setSupplier(e.target.value)}
              placeholder="华安消防门业有限公司"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '规格型号' : 'Specification'}
            </label>
            <input
              className="sub-input"
              value={specification}
              onChange={(e) => setSpecification(e.target.value)}
              placeholder="GFM-1521-b5A1.50(甲级)"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '计划现场使用日期' : 'Planned Site Use Date'}
            </label>
            <input
              type="date"
              className="sub-input"
              value={plannedUseDate}
              onChange={(e) => setPlannedUseDate(e.target.value)}
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '审查截止日期' : 'Review Due Date'}
            </label>
            <input
              type="date"
              className="sub-input"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '与设计/规范差异说明' : 'Deviation Notes'}
          </label>
          <textarea
            rows={3}
            className="sub-textarea"
            value={deviationNotes}
            onChange={(e) => setDeviationNotes(e.target.value)}
            placeholder={
              locale === 'zh'
                ? '如有规格替代、选型调整或构造偏离请逐条说明，无偏离可填“无”'
                : 'Describe any deviations from contract specs or drawings'
            }
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '外部关联来源（可选，如 qms）' : 'External Ref System'}
            </label>
            <input
              className="sub-input"
              value={externalRefSystem}
              onChange={(e) => setExternalRefSystem(e.target.value)}
              placeholder="qms"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '外部单据编号（可选）' : 'External Ref No.'}
            </label>
            <input
              className="sub-input"
              value={externalRefNo}
              onChange={(e) => setExternalRefNo(e.target.value)}
              placeholder="QMS-INSP-2605-014"
            />
          </div>
        </div>
      </form>
    </Drawer>
  )
}
