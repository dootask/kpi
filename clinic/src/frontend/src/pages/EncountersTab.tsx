import { Lock, Stethoscope } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { StatusBadge, toneForEncounterStatus } from '@/components/StatusBadge'
import { formatClinicDateTime, useT } from '@/lib/i18n'
import type { Encounter } from '@/lib/types'

export function EncountersTab({
  departments,
  encounters,
  clinicalAccess,
  filters,
  onFiltersChange,
  onOpenEncounter,
}: {
  departments: string[]
  encounters: Encounter[]
  clinicalAccess: boolean
  filters: { department: string; status: string }
  onFiltersChange: (next: { department: string; status: string }) => void
  onOpenEncounter: (id: string) => void
}) {
  const { t, locale } = useT()

  const encStatusLabel = (s: string) => {
    if (s === 'signed') return t('eSigned')
    if (s === 'amended') return t('eAmended')
    return t('eDraft')
  }

  return (
    <div className="space-y-4">
      {!clinicalAccess && (
        <div className="flex items-start gap-2.5 rounded-2xl bg-[var(--warning-soft)] p-3.5 text-xs text-[var(--warning-text)]">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <div>{t('restrictedBanner')}</div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <AppSelect
          variant="pill"
          value={filters.department}
          onValueChange={(v) => onFiltersChange({ ...filters, department: v })}
          options={[
            { value: 'all', label: t('allDepartments') },
            ...departments.map((d) => ({ value: d, label: d })),
          ]}
        />
        <AppSelect
          variant="pill"
          value={filters.status}
          onValueChange={(v) => onFiltersChange({ ...filters, status: v })}
          options={[
            { value: 'all', label: t('allStatuses') },
            { value: 'draft', label: t('eDraft') },
            { value: 'signed', label: t('eSigned') },
            { value: 'amended', label: t('eAmended') },
          ]}
        />
      </div>

      <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
        <div className="flex items-center gap-2 px-4 py-3.5">
          <h3 className="text-sm font-semibold text-[var(--text)]">
            {locale === 'zh' ? '接诊记录与病历版本' : 'Clinical Encounters'}
          </h3>
          <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
            <span>{encounters.length}</span>
          </span>
        </div>

        {encounters.length === 0 ? (
          <div className="py-12 text-center text-xs text-[var(--text-3)]">{t('noData')}</div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-y border-[var(--separator)] bg-[var(--block-2)] text-[var(--text-3)]">
                    <th className="py-2.5 pl-4 pr-3 font-medium whitespace-nowrap">
                      {locale === 'zh' ? '接诊号 / 版本' : 'Encounter'}
                    </th>
                    <th className="px-3 py-2.5 font-medium whitespace-nowrap">
                      {locale === 'zh' ? '患者 / 科室医生' : 'Patient & Provider'}
                    </th>
                    <th className="px-3 py-2.5 font-medium whitespace-nowrap">
                      {locale === 'zh' ? '主诉与诊断（权限隔离）' : 'Chief Complaint & Dx'}
                    </th>
                    <th className="px-3 py-2.5 font-medium whitespace-nowrap">
                      {locale === 'zh' ? '病历状态' : 'Status'}
                    </th>
                    <th className="px-3 py-2.5 font-medium whitespace-nowrap">
                      {locale === 'zh' ? '外部收费' : 'Billing Ref'}
                    </th>
                    <th className="py-2.5 pl-3 pr-4 text-right font-medium whitespace-nowrap">
                      {locale === 'zh' ? '操作' : 'Action'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)]">
                  {encounters.map((e) => (
                    <tr
                      key={e.id}
                      onClick={() => onOpenEncounter(e.id)}
                      className="cursor-pointer transition-colors cl-hover-block"
                    >
                      <td className="py-3 pl-4 pr-3 whitespace-nowrap">
                        <div className="font-semibold tabular-nums text-[var(--text)]">
                          {e.encounter_no}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                          v{e.current_version} · {formatClinicDateTime(e.updated_at, locale)}
                        </div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="font-medium text-[var(--text)]">
                          {e.patient_name || e.patient_masked_name}{' '}
                          <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                            {e.patient_code}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                          {e.department} · {e.provider_name}
                        </div>
                      </td>
                      <td className="px-3 py-3 max-w-[300px]">
                        {e.clinical_restricted ? (
                          <span className="inline-flex items-center gap-1 text-[var(--text-3)]">
                            <Lock className="h-3 w-3" />
                            {locale === 'zh' ? '仅医护可见' : 'Clinical role required'}
                          </span>
                        ) : (
                          <div>
                            <div className="truncate font-medium text-[var(--text)]">
                              {e.latest_note?.chief_complaint || '—'}
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-[var(--text-3)]">
                              {e.latest_note?.diagnosis || (locale === 'zh' ? '待补充诊断' : 'Pending diagnosis')}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <StatusBadge
                          label={encStatusLabel(e.status)}
                          tone={toneForEncounterStatus(e.status)}
                        />
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-[var(--text-2)]">
                        {e.billing_status_ref}
                      </td>
                      <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation()
                            onOpenEncounter(e.id)
                          }}
                          className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)]"
                        >
                          <Stethoscope className="h-3 w-3" />
                          {t('actionOpenEncounter')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="divide-y divide-[var(--separator)] md:hidden">
              {encounters.map((e) => (
                <div
                  key={e.id}
                  onClick={() => onOpenEncounter(e.id)}
                  className="cursor-pointer space-y-2 p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[var(--text)]">
                        {e.patient_name || e.patient_masked_name}{' '}
                        <span className="text-xs font-normal text-[var(--text-3)] tabular-nums">
                          {e.patient_code}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs text-[var(--text-3)] tabular-nums">
                        {e.encounter_no} · v{e.current_version} · {e.department} {e.provider_name}
                      </div>
                    </div>
                    <StatusBadge
                      label={encStatusLabel(e.status)}
                      tone={toneForEncounterStatus(e.status)}
                    />
                  </div>
                  <div className="text-xs text-[var(--text-2)]">
                    {e.clinical_restricted
                      ? locale === 'zh'
                        ? '病历内容按最小可见隔离（仅见运营状态）'
                        : 'Clinical details restricted'
                      : `${e.latest_note?.chief_complaint || '—'} · ${e.latest_note?.diagnosis || ''}`}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
