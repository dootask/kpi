import { useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2 } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { DrawerShell } from '@/components/DrawerShell'
import { UserPicker } from '@/components/UserPicker'
import { api, formatMinorDisplay, parseDecimalInputToMinor } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { CashLocation } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export interface ShiftOpenAndLocationDrawerProps {
  open: boolean
  mode: 'open_shift' | 'new_location'
  locations: Array<CashLocation>
  onClose: () => void
  onSuccess: () => void
}

export default function ShiftOpenAndLocationDrawer({
  open,
  mode,
  locations,
  onClose,
  onSuccess,
}: ShiftOpenAndLocationDrawerProps) {
  const { t } = useLocale()
  const displayMode = useFrozenSnapshot(mode, open) ?? 'open_shift'

  // Open shift state
  const [locationId, setLocationId] = useState('')
  const [businessDate, setBusinessDate] = useState('2027-02-01')
  const [shiftName, setShiftName] = useState('')
  const [confirmPhysical, setConfirmPhysical] = useState(true)
  const [preview, setPreview] = useState<{
    can_open: boolean
    currency: string
    opening_source: string
    expected_opening_minor: number
    unresolved_differences_count: number
    in_transit_transfers_count: number
  } | null>(null)

  // New location state
  const [locCode, setLocCode] = useState('')
  const [locName, setLocName] = useState('')
  const [locType, setLocType] = useState<'till' | 'safe' | 'treasury'>('till')
  const [currency, setCurrency] = useState('CNY')
  const [initBalStr, setInitBalStr] = useState('1000.00')
  const [custodian, setCustodian] = useState({ userid: 301, name: '杜晓' })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    if (mode === 'open_shift') {
      const idleLoc = locations.find((l) => !l.active_shift_id) ?? locations[0]
      setLocationId(idleLoc?.id ?? '')
      setBusinessDate('2027-02-01')
      setShiftName('')
      setConfirmPhysical(true)
    } else {
      setLocCode('')
      setLocName('')
      setLocType('till')
      setCurrency('CNY')
      setInitBalStr('1000.00')
      setCustodian({ userid: 301, name: '杜晓' })
    }
  }, [open, mode, locations])

  useEffect(() => {
    if (!open || mode !== 'open_shift' || !locationId) {
      setPreview(null)
      return
    }
    let cancelled = false
    api
      .previewShiftOpening(locationId)
      .then((res) => {
        if (!cancelled) setPreview(res)
      })
      .catch(() => {
        if (!cancelled) setPreview(null)
      })
    return () => {
      cancelled = true
    }
  }, [open, mode, locationId])

  async function handleOpenShift() {
    if (!locationId) return
    if (!confirmPhysical) {
      await showToast('warning', t('请先确认已点清期初实物现钞', 'Confirm physical opening cash first'))
      return
    }
    setBusy(true)
    try {
      await api.openShift({
        location_id: locationId,
        business_date: businessDate,
        shift_name: shiftName.trim() || undefined,
        confirm_physical_received: confirmPhysical,
      })
      await showToast('success', t('班次已开启，已绑定前班交接基数', 'Shift opened'))
      onSuccess()
      onClose()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateLocation() {
    if (!locCode.trim() || !locName.trim()) {
      await showToast('warning', t('请填写钱箱编码与名称', 'Enter location code and name'))
      return
    }
    const initMinor = parseDecimalInputToMinor(initBalStr) ?? 0
    setBusy(true)
    try {
      await api.createLocation({
        code: locCode.trim().toUpperCase(),
        name: locName.trim(),
        location_type: locType,
        currency,
        custodian_id: custodian.userid,
        custodian_name: custodian.name,
        initial_balance_minor: Math.max(0, initMinor),
      })
      await showToast('success', t('钱箱位置已创建', 'Cash location created'))
      onSuccess()
      onClose()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={
        displayMode === 'open_shift'
          ? t('确认期初并开班', 'Open Cash Shift')
          : t('新增单币种钱箱 / 保险箱', 'Create Cash Location')
      }
      subtitle={
        displayMode === 'open_shift'
          ? t('同钱箱仅允许一个活动班，期初自动承接上期实物交接基数', 'Max 1 active shift per location; inherits previous handoff')
          : t('单位置锁定单一币种，禁止跨币种混合记账', 'Single currency per location')
      }
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg px-4 text-xs font-medium bg-[var(--fill-button)] text-[var(--text)] cb-hover-fill"
          >
            {t('取消', 'Cancel')}
          </button>
          {displayMode === 'open_shift' ? (
            <button
              type="button"
              disabled={busy || (preview !== null && !preview.can_open)}
              onClick={() => void handleOpenShift()}
              className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg px-4 text-xs font-medium bg-[var(--brand)] text-white cb-hover-primary disabled:opacity-50"
            >
              {busy ? t('开班中...', 'Opening...') : t('确认期初开班', 'Confirm & Open')}
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCreateLocation()}
              className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg px-4 text-xs font-medium bg-[var(--brand)] text-white cb-hover-primary disabled:opacity-50"
            >
              {busy ? t('创建中...', 'Creating...') : t('创建钱箱', 'Create Location')}
            </button>
          )}
        </div>
      }
    >
      {displayMode === 'open_shift' ? (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('选择钱箱位置', 'Cash Location')}
            </label>
            <AppSelect
              value={locationId}
              onValueChange={setLocationId}
              options={locations.map((l) => ({
                value: l.id,
                label: `${l.code} · ${l.name} (${l.currency})${l.active_shift_id ? t(' [已有活动班]', ' [Active]') : ''}`,
              }))}
            />
          </div>

          {preview ? (
            <div
              className={`rounded-xl p-3.5 text-xs ${
                preview.can_open
                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                  : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {preview.can_open ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0" />
                )}
                <span>
                  {preview.can_open
                    ? t('允许开班 · 期初自动关联交接基数', 'Ready to Open · Linked Opening Float')
                    : t('该钱箱已存在活动班次，须先关班后才可开新班', 'Active shift already open on this location')}
                </span>
              </div>
              <p className="mt-1.5 tabular-nums">
                {t('应承接期初实物：', 'Expected Opening Float: ')}
                <strong>{formatMinorDisplay(preview.expected_opening_minor, preview.currency)}</strong>{' '}
                ({preview.opening_source === 'prev_handoff' ? t('前班交接', 'Previous Handoff') : t('初始备用金', 'Initial Float')})
              </p>
              {preview.unresolved_differences_count > 0 ||
              preview.in_transit_transfers_count > 0 ? (
                <p className="mt-1 opacity-90">
                  {t(
                    `提醒：未决差异 ${preview.unresolved_differences_count} 项，在途移交 ${preview.in_transit_transfers_count} 笔。`,
                    `Notice: ${preview.unresolved_differences_count} open variances, ${preview.in_transit_transfers_count} in-transit transfers.`,
                  )}
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 min-w-0">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('营业日期', 'Business Date')}
              </label>
              <input
                type="date"
                value={businessDate}
                onChange={(e) => setBusinessDate(e.target.value)}
                className="cb-input"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('班次名称（可选）', 'Shift Name (Optional)')}
              </label>
              <input
                type="text"
                value={shiftName}
                onChange={(e) => setShiftName(e.target.value)}
                placeholder={t('如：2027-02-01 晚班', 'e.g. 2027-02-01 Evening')}
                className="cb-input"
              />
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-[var(--block-2)] p-3 text-xs text-[var(--text)]">
            <span className="flex h-5 items-center">
              <input
                type="checkbox"
                checked={confirmPhysical}
                onChange={(e) => setConfirmPhysical(e.target.checked)}
                className="h-4 w-4 rounded accent-[var(--brand)]"
              />
            </span>
            <span className="leading-5">
              {t(
                '本人已现场清点期初实物纸币/硬币并确认与上述前班交接金额完全一致',
                'I have physically verified the opening banknotes and coins match the handoff base above.',
              )}
            </span>
          </label>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('钱箱编码', 'Location Code')}
              </label>
              <input
                type="text"
                value={locCode}
                onChange={(e) => setLocCode(e.target.value)}
                placeholder="SZ01-B"
                className="cb-input uppercase"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('位置类型', 'Location Type')}
              </label>
              <AppSelect
                value={locType}
                onValueChange={(v) => setLocType(v as typeof locType)}
                options={[
                  { value: 'till', label: t('门店收银钱箱', 'Store Till') },
                  { value: 'safe', label: t('门店保险箱', 'Store Safe') },
                  { value: 'treasury', label: t('总部财务现金库', 'Treasury Vault') },
                ]}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('位置名称', 'Location Name')}
            </label>
            <input
              type="text"
              value={locName}
              onChange={(e) => setLocName(e.target.value)}
              placeholder={t('苏州一店 · 2号收银钱箱', 'Suzhou Store 1 · Till 2')}
              className="cb-input"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('单一锁定币种', 'Locked Currency')}
              </label>
              <AppSelect
                value={currency}
                onValueChange={setCurrency}
                options={[
                  { value: 'CNY', label: 'CNY · 人民币' },
                  { value: 'USD', label: 'USD · 美元' },
                  { value: 'EUR', label: 'EUR · 欧元' },
                  { value: 'HKD', label: 'HKD · 港币' },
                ]}
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('初始备用金', 'Initial Float')}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={initBalStr}
                onChange={(e) => setInitBalStr(e.target.value)}
                className="cb-input tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('默认保管人', 'Default Custodian')}
            </label>
            <UserPicker
              userid={custodian.userid}
              name={custodian.name}
              onChange={setCustodian}
            />
          </div>
        </div>
      )}
    </DrawerShell>
  )
}
