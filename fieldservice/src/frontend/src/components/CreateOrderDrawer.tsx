import { useEffect, useState } from 'react'
import { Plus, Trash2, UserPlus } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { createServiceOrder } from '@/lib/api'
import { pickUsersSafe, showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import type { OrderDetail, Priority, ServiceType, TemplateSpec } from '@/lib/types'

interface CreateOrderDrawerProps {
  open: boolean
  onClose: () => void
  templates: TemplateSpec[]
  defaultTimezone: string
  onCreated: (detail: OrderDetail) => void
}

export default function CreateOrderDrawer({
  open,
  onClose,
  templates,
  defaultTimezone,
  onCreated,
}: CreateOrderDrawerProps) {
  const { locale } = useT()
  const [templateCode, setTemplateCode] = useState('')
  const [title, setTitle] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [customerContact, setCustomerContact] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [siteName, setSiteName] = useState('')
  const [siteAddress, setSiteAddress] = useState('')
  const [equipmentCode, setEquipmentCode] = useState('')
  const [equipmentName, setEquipmentName] = useState('')
  const [serviceType, setServiceType] = useState<ServiceType>('repair')
  const [priority, setPriority] = useState<Priority>('normal')
  const [slaHours, setSlaHours] = useState('4')
  const [timezone, setTimezone] = useState(defaultTimezone || 'Asia/Shanghai')
  const [skillsText, setSkillsText] = useState('')
  const [safetyText, setSafetyText] = useState('')
  const [techId, setTechId] = useState(0)
  const [techName, setTechName] = useState('')
  const [materials, setMaterials] = useState<
    Array<{ partCode: string; partName: string; unit: string; authorizedQty: number }>
  >([])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setTimezone(defaultTimezone || 'Asia/Shanghai')
  }, [open, defaultTimezone])

  function applyTemplate(code: string) {
    setTemplateCode(code)
    const tmpl = templates.find((x) => x.code === code)
    if (!tmpl) return
    setServiceType(tmpl.serviceType)
    setSlaHours(String(tmpl.defaultSlaHours))
    setSkillsText(tmpl.requiredSkills.join(', '))
    setSafetyText(tmpl.safetyPrereqs.join('\n'))
    setMaterials(tmpl.materials.map((m) => ({ ...m })))
  }

  async function handlePickTech() {
    const res = await pickUsersSafe({
      selected: techId > 0 ? [techId] : [],
      max: 1,
      title: locale === 'zh' ? '选择主执行技师' : 'Select Primary Technician',
    })
    if (res.status === 'picked') {
      const picked = res.users[0]
      if (picked) {
        setTechId(picked.userid)
        setTechName(picked.nickname)
      } else {
        setTechId(0)
        setTechName('')
      }
    } else if (res.status === 'standalone') {
      await showToast(
        'info',
        locale === 'zh'
          ? '独立预览模式下可先建草稿或填写技师姓名'
          : 'Standalone mode: you can enter technician name directly',
      )
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim() || !customerName.trim() || !siteName.trim() || !equipmentCode.trim()) {
      await showToast(
        'warning',
        locale === 'zh'
          ? '请填写工单标题、客户名称、站点与设备编码'
          : 'Title, customer, site, and equipment code are required',
      )
      return
    }
    setSaving(true)
    try {
      const skills = skillsText
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean)
      const safety = safetyText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
      const detail = await createServiceOrder(
        {
          templateCode,
          title: title.trim(),
          customerName: customerName.trim(),
          customerContact: customerContact.trim(),
          customerPhone: customerPhone.trim(),
          siteName: siteName.trim(),
          siteAddress: siteAddress.trim(),
          equipmentCode: equipmentCode.trim(),
          equipmentName: equipmentName.trim(),
          serviceType,
          priority,
          slaHours: Number(slaHours) || 4,
          timezone,
          requiredSkills: skills,
          safetyPrereqs: safety,
          primaryTechId: techId || (techName.trim() ? 201 : 0),
          primaryTechName: techName.trim(),
          materials: materials.filter((m) => m.partCode.trim()),
        },
        `create-${Date.now()}`,
      )
      onCreated(detail)
      onClose()
      // Reset fields after close
      setTitle('')
      setCustomerName('')
      setCustomerContact('')
      setCustomerPhone('')
      setSiteName('')
      setSiteAddress('')
      setEquipmentCode('')
      setEquipmentName('')
      setTemplateCode('')
      setTechId(0)
      setTechName('')
      setMaterials([])
      await showToast(
        'success',
        locale === 'zh'
          ? `已创建外勤工单 ${detail.order.orderNo}`
          : `Created order ${detail.order.orderNo}`,
      )
    } catch (err) {
      await showToast('error', String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={locale === 'zh' ? '新建外勤服务工单' : 'New Field Service Order'}
      subtitle={
        locale === 'zh'
          ? '支持从标准模板快速带出 SLA、技能标签、安全前置与授权材料'
          : 'Create from template with SLA, skills, safety prerequisites, and authorized materials'
      }
      footer={
        <>
          <button type="button" onClick={onClose} className="fs-btn-secondary">
            {locale === 'zh' ? '取消' : 'Cancel'}
          </button>
          <button
            type="submit"
            form="fs-create-order-form"
            disabled={saving}
            className="fs-btn-primary"
          >
            {saving
              ? locale === 'zh'
                ? '创建中…'
                : 'Creating…'
              : locale === 'zh'
                ? '创建工单'
                : 'Create Order'}
          </button>
        </>
      }
    >
      <form id="fs-create-order-form" onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '服务模板（可选）' : 'Template (Optional)'}
          </label>
          <AppSelect
            value={templateCode}
            onValueChange={applyTemplate}
            placeholder={locale === 'zh' ? '选择标准外勤模板…' : 'Choose template…'}
            options={[
              { value: '', label: locale === 'zh' ? '不使用模板（自定义）' : 'Custom (No Template)' },
              ...templates.map((tm) => ({
                value: tm.code,
                label: locale === 'zh' ? tm.nameZh : tm.nameEn,
              })),
            ]}
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '工单标题 *' : 'Order Title *'}
          </label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={locale === 'zh' ? '例如：AHU-04 空气处理机组轴承巡检' : 'e.g. AHU-04 Bearing Inspection'}
            className="fs-input"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '客户名称 *' : 'Customer Name *'}
            </label>
            <input
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder={locale === 'zh' ? '海棠商厦' : 'Haitang Plaza'}
              className="fs-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '客户联系人' : 'Customer Contact'}
            </label>
            <input
              value={customerContact}
              onChange={(e) => setCustomerContact(e.target.value)}
              placeholder={locale === 'zh' ? '李娜' : 'Li Na'}
              className="fs-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '站点名称 *' : 'Site Name *'}
            </label>
            <input
              value={siteName}
              onChange={(e) => setSiteName(e.target.value)}
              placeholder={locale === 'zh' ? '海棠商厦 B1 空调机房' : 'B1 Mechanical Room'}
              className="fs-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '设备编码 *' : 'Equipment Code *'}
            </label>
            <input
              value={equipmentCode}
              onChange={(e) => setEquipmentCode(e.target.value)}
              placeholder="AHU-03"
              className="fs-input"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '服务类型' : 'Service Type'}
            </label>
            <AppSelect
              value={serviceType}
              onValueChange={(v) => setServiceType(v as ServiceType)}
              options={[
                { value: 'repair', label: locale === 'zh' ? '维修' : 'Repair' },
                { value: 'inspect', label: locale === 'zh' ? '巡检' : 'Inspect' },
                { value: 'install', label: locale === 'zh' ? '安装' : 'Install' },
                { value: 'followup', label: locale === 'zh' ? '回访' : 'Follow-up' },
              ]}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '优先级' : 'Priority'}
            </label>
            <AppSelect
              value={priority}
              onValueChange={(v) => setPriority(v as Priority)}
              options={[
                { value: 'low', label: locale === 'zh' ? '低' : 'Low' },
                { value: 'normal', label: locale === 'zh' ? '常规' : 'Normal' },
                { value: 'high', label: locale === 'zh' ? '高' : 'High' },
                { value: 'urgent', label: locale === 'zh' ? '紧急' : 'Urgent' },
              ]}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? 'SLA（小时）' : 'SLA (hrs)'}
            </label>
            <input
              type="number"
              min={1}
              max={168}
              value={slaHours}
              onChange={(e) => setSlaHours(e.target.value)}
              className="fs-input tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '项目时区' : 'Timezone'}
            </label>
            <AppSelect
              value={timezone}
              onValueChange={setTimezone}
              options={[
                { value: 'Asia/Shanghai', label: 'Asia/Shanghai' },
                { value: 'UTC', label: 'UTC' },
                { value: 'Asia/Singapore', label: 'Asia/Singapore' },
                { value: 'Asia/Tokyo', label: 'Asia/Tokyo' },
              ]}
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '主执行技师（可留空先建草稿）' : 'Primary Technician (Optional)'}
          </label>
          <div className="flex items-center gap-2">
            <input
              value={techName}
              onChange={(e) => setTechName(e.target.value)}
              placeholder={locale === 'zh' ? '点击右侧从组织架构选人…' : 'Pick from directory…'}
              className="fs-input flex-1"
            />
            <button
              type="button"
              onClick={handlePickTech}
              className="fs-btn-secondary shrink-0"
            >
              <UserPlus className="h-3.5 w-3.5" />
              {locale === 'zh' ? '选人' : 'Pick'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '所需技能（逗号分隔）' : 'Required Skills'}
            </label>
            <input
              value={skillsText}
              onChange={(e) => setSkillsText(e.target.value)}
              placeholder="HVAC, 电气检测"
              className="fs-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '站点详细地址' : 'Site Address'}
            </label>
            <input
              value={siteAddress}
              onChange={(e) => setSiteAddress(e.target.value)}
              placeholder={locale === 'zh' ? '上海市静安区…' : 'Street address'}
              className="fs-input"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '安全前置条件（每行一条）' : 'Safety Prerequisites (one per line)'}
          </label>
          <textarea
            rows={2}
            value={safetyText}
            onChange={(e) => setSafetyText(e.target.value)}
            placeholder={locale === 'zh' ? '切断主电源并挂牌上锁 (LOTO)' : 'Lockout/Tagout (LOTO)'}
            className="fs-textarea"
          />
        </div>

        <div className="border-t border-[var(--separator)] pt-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text)]">
              {locale === 'zh' ? '初始授权材料清单' : 'Initial Authorized Materials'}
            </span>
            <button
              type="button"
              onClick={() =>
                setMaterials((prev) => [
                  ...prev,
                  { partCode: '', partName: '', unit: '件', authorizedQty: 1 },
                ])
              }
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)] hover:underline"
            >
              <Plus className="h-3.5 w-3.5" />
              {locale === 'zh' ? '添加材料' : 'Add Material'}
            </button>
          </div>
          {materials.length === 0 ? (
            <p className="text-xs text-[var(--text-3)]">
              {locale === 'zh' ? '暂未配置初始授权材料' : 'No initial materials configured'}
            </p>
          ) : (
            <div className="space-y-2">
              {materials.map((m, idx) => (
                <div key={idx} className="grid grid-cols-12 items-center gap-2">
                  <input
                    value={m.partCode}
                    onChange={(e) =>
                      setMaterials((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, partCode: e.target.value } : x)),
                      )
                    }
                    placeholder={locale === 'zh' ? '编码' : 'Code'}
                    className="fs-input col-span-3 text-xs"
                  />
                  <input
                    value={m.partName}
                    onChange={(e) =>
                      setMaterials((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, partName: e.target.value } : x)),
                      )
                    }
                    placeholder={locale === 'zh' ? '材料名称' : 'Part Name'}
                    className="fs-input col-span-4 text-xs"
                  />
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={m.authorizedQty}
                    onChange={(e) =>
                      setMaterials((prev) =>
                        prev.map((x, i) =>
                          i === idx ? { ...x, authorizedQty: Number(e.target.value) || 0 } : x,
                        ),
                      )
                    }
                    className="fs-input col-span-2 text-xs tabular-nums"
                  />
                  <input
                    value={m.unit}
                    onChange={(e) =>
                      setMaterials((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, unit: e.target.value } : x)),
                      )
                    }
                    className="fs-input col-span-2 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setMaterials((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-1 inline-flex h-8 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </form>
    </Drawer>
  )
}
