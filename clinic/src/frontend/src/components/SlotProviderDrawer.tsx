import { useEffect, useState } from 'react'
import { Drawer } from '@/components/Drawer'
import { AppSelect } from '@/components/AppSelect'
import { clinicApi, ApiError } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import type { CurrentUser, Provider } from '@/lib/types'

export interface SlotProviderDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  providers: Provider[]
  today: string
  user: CurrentUser | null
  onCreated: () => void
}

export default function SlotProviderDrawer({
  open,
  onOpenChange,
  providers,
  today,
  user,
  onCreated,
}: SlotProviderDrawerProps) {
  const { t, locale } = useT()
  const [tab, setTab] = useState<'slot' | 'provider'>('slot')
  const [submitting, setSubmitting] = useState(false)

  // Slot fields
  const [providerId, setProviderId] = useState('')
  const [slotDate, setSlotDate] = useState(today)
  const [startTime, setStartTime] = useState('15:30')
  const [endTime, setEndTime] = useState('15:50')
  const [visitType, setVisitType] = useState('any')
  const [capacity, setCapacity] = useState('2')
  const [held, setHeld] = useState('0')

  // Provider fields
  const [pName, setPName] = useState('')
  const [pTitle, setPTitle] = useState('主治医师')
  const [pDept, setPDept] = useState('内科')
  const [pLicense, setPLicense] = useState('')
  const [pLicenseValid, setPLicenseValid] = useState('2029-12-31')
  const [pRoom, setPRoom] = useState('')

  useEffect(() => {
    if (!open) return
    setSlotDate(today || new Date().toISOString().slice(0, 10))
    if (!providerId && providers.length > 0) {
      setProviderId(providers[0].id)
    }
  }, [open, providers, providerId, today])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    try {
      if (tab === 'slot') {
        await clinicApi.createSlot({
          provider_id: providerId,
          slot_date: slotDate,
          start_time: startTime,
          end_time: endTime,
          visit_type: visitType,
          capacity: Number(capacity) || 1,
          held: Number(held) || 0,
        })
        void showToast('success', locale === 'zh' ? '门诊号源已发布' : 'Slot published')
      } else {
        await clinicApi.createProvider({
          name: pName.trim(),
          title: pTitle.trim(),
          department: pDept.trim(),
          license_no: pLicense.trim(),
          license_valid_until: pLicenseValid,
          room_label: pRoom.trim(),
          role: 'doctor',
        })
        void showToast('success', locale === 'zh' ? '医生排班档案已创建' : 'Provider added')
        setPName('')
        setPLicense('')
        setPRoom('')
      }
      onCreated()
      onOpenChange(false)
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('newSlot')}
      description={
        locale === 'zh'
          ? '配置科室医生资质与门诊时段，自动校验同医生时段不重叠'
          : 'Configure clinician schedules and slots with non-overlap validation'
      }
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)]"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="clinic-slot-provider-form"
            disabled={submitting}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white cl-hover-primary disabled:opacity-50"
          >
            {submitting ? t('loading') : t('save')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          <button
            type="button"
            onClick={() => setTab('slot')}
            className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
              tab === 'slot'
                ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                : 'text-[var(--text-2)]'
            }`}
          >
            {locale === 'zh' ? '新增门诊号源' : 'Add Slot'}
          </button>
          {user?.permissions.manage_config && (
            <button
              type="button"
              onClick={() => setTab('provider')}
              className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
                tab === 'provider'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                  : 'text-[var(--text-2)]'
              }`}
            >
              {locale === 'zh' ? '新增执业医生' : 'Add Provider'}
            </button>
          )}
        </div>

        <form id="clinic-slot-provider-form" onSubmit={handleSubmit} className="space-y-3.5">
          {tab === 'slot' ? (
            <>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '坐诊医生' : 'Provider'}
                </label>
                <AppSelect
                  value={providerId}
                  onValueChange={setProviderId}
                  options={providers.map((p) => ({
                    value: p.id,
                    label: `${p.department} · ${p.name} (${p.title})`,
                  }))}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {locale === 'zh' ? '出诊日期' : 'Date'}
                  </label>
                  <input
                    type="date"
                    required
                    value={slotDate}
                    onChange={(e) => setSlotDate(e.target.value)}
                    className="cl-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {locale === 'zh' ? '开始时间' : 'Start'}
                  </label>
                  <input
                    type="time"
                    required
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="cl-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {locale === 'zh' ? '结束时间' : 'End'}
                  </label>
                  <input
                    type="time"
                    required
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="cl-input"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {locale === 'zh' ? '号源类型' : 'Visit Type'}
                  </label>
                  <AppSelect
                    value={visitType}
                    onValueChange={setVisitType}
                    options={[
                      { value: 'any', label: t('visitAny') },
                      { value: 'initial', label: t('visitInitial') },
                      { value: 'followup', label: t('visitFollowup') },
                    ]}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {locale === 'zh' ? '总容量 (capacity)' : 'Capacity'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={capacity}
                    onChange={(e) => setCapacity(e.target.value)}
                    className="cl-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {locale === 'zh' ? '预留号 (held)' : 'Held'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={held}
                    onChange={(e) => setHeld(e.target.value)}
                    className="cl-input"
                  />
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {locale === 'zh' ? '医生姓名 *' : 'Name *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={pName}
                    onChange={(e) => setPName(e.target.value)}
                    placeholder={locale === 'zh' ? '例如：陈致远' : 'Dr. Chen'}
                    className="cl-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {locale === 'zh' ? '职称' : 'Title'}
                  </label>
                  <input
                    type="text"
                    value={pTitle}
                    onChange={(e) => setPTitle(e.target.value)}
                    className="cl-input"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {locale === 'zh' ? '科室 *' : 'Department *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={pDept}
                    onChange={(e) => setPDept(e.target.value)}
                    className="cl-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {locale === 'zh' ? '诊室门牌' : 'Room Label'}
                  </label>
                  <input
                    type="text"
                    value={pRoom}
                    onChange={(e) => setPRoom(e.target.value)}
                    placeholder={locale === 'zh' ? '内科 203 诊室' : 'Room 203'}
                    className="cl-input"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {locale === 'zh' ? '执业证编号' : 'License No.'}
                  </label>
                  <input
                    type="text"
                    value={pLicense}
                    onChange={(e) => setPLicense(e.target.value)}
                    className="cl-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {locale === 'zh' ? '资质有效期至' : 'License Valid Until'}
                  </label>
                  <input
                    type="date"
                    value={pLicenseValid}
                    onChange={(e) => setPLicenseValid(e.target.value)}
                    className="cl-input"
                  />
                </div>
              </div>
            </>
          )}
        </form>
      </div>
    </Drawer>
  )
}
