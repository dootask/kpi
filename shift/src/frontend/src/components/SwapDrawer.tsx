import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { api, ApiError } from '@/lib/api'
import { hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { EmployeeRecord, ShiftAssignmentRecord } from '@/lib/types'
import { AppSelect } from './AppSelect'
import {
  FieldLabel,
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
} from './CommonUI'

export interface SwapDrawerProps {
  open: boolean
  onClose: () => void
  assignments: ShiftAssignmentRecord[]
  employees: EmployeeRecord[]
  onCreated: () => void
}

export default function SwapDrawer({
  open,
  onClose,
  assignments,
  employees,
  onCreated,
}: SwapDrawerProps) {
  const { lang, t } = useI18n()
  const [kind, setKind] = useState('swap')
  const [reqAsgId, setReqAsgId] = useState('')
  const [targetEmpId, setTargetEmpId] = useState('')
  const [targetAsgId, setTargetAsgId] = useState('')
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errMsg, setErrMsg] = useState('')

  const activeEmps = employees.filter((e) => e.employmentStatus === 'active')
  const selectedReq = assignments.find((a) => a.id === reqAsgId)
  const targetAssignments = assignments.filter(
    (a) => a.employeeId === targetEmpId && a.id !== reqAsgId,
  )

  useEffect(() => {
    if (!open) return
    setErrMsg('')
    setKind('swap')
    setReqAsgId(assignments[0]?.id || '')
    const secondEmp = activeEmps.find(
      (e) => e.id !== assignments[0]?.employeeId,
    )
    setTargetEmpId(secondEmp?.id || '')
    setTargetAsgId('')
    setReason('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!reqAsgId || !targetEmpId) {
      setErrMsg(
        lang === 'en'
          ? 'Select source shift and colleague'
          : '请选择原班次和目标同事',
      )
      return
    }
    setSubmitting(true)
    setErrMsg('')
    try {
      await api.createSwap(
        {
          requesterAssignmentId: reqAsgId,
          targetEmployeeId: targetEmpId,
          targetAssignmentId: kind === 'swap' ? targetAsgId : '',
          kind,
          reason,
        },
        `swap-${reqAsgId}-${targetEmpId}-${Date.now()}`,
      )
      await hostToast(
        'success',
        lang === 'en'
          ? 'Swap request submitted (awaiting colleague confirmation)'
          : '换班申请已发起，等待对方确认与主管审批',
      )
      onCreated()
      onClose()
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : String(err)
      setErrMsg(msg)
      await hostToast('error', msg)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={t('requestSwap')}
      subtitle={t('swapGateHint')}
      footer={
        <>
          <SecondaryButton onClick={onClose}>{t('btnCancel')}</SecondaryButton>
          <PrimaryButton
            disabled={submitting}
            onClick={() => {
              const f = document.getElementById(
                'swap-request-form',
              ) as HTMLFormElement | null
              f?.requestSubmit()
            }}
          >
            {submitting ? t('loading') : t('btnSave')}
          </PrimaryButton>
        </>
      }
    >
      <form id="swap-request-form" onSubmit={handleSubmit} className="space-y-4">
        {errMsg ? (
          <div className="flex items-start gap-2 rounded-xl bg-[var(--danger-soft)] px-3 py-2.5 text-xs text-[var(--danger-text)]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errMsg}</span>
          </div>
        ) : null}

        <div>
          <FieldLabel required>
            {lang === 'en' ? 'Request Type' : '申请类型'}
          </FieldLabel>
          <AppSelect
            value={kind}
            onValueChange={setKind}
            options={[
              {
                value: 'swap',
                label: lang === 'en' ? 'Mutual Shift Swap' : '双向换班',
              },
              {
                value: 'cover',
                label: lang === 'en' ? 'Single Shift Cover' : '单向顶班/代班',
              },
              {
                value: 'temp_overtime',
                label: lang === 'en' ? 'Temp Overtime Cover' : '临时加班调配',
              },
            ]}
          />
        </div>

        <div>
          <FieldLabel required>
            {lang === 'en' ? 'Original Shift' : '申请调换的班次'}
          </FieldLabel>
          <AppSelect
            value={reqAsgId}
            onValueChange={setReqAsgId}
            placeholder={lang === 'en' ? 'Select shift' : '请选择班次'}
            options={assignments.map((a) => ({
              value: a.id,
              label: `${a.employeeName} · ${a.workDate} ${a.startTime}-${a.endTime} (${a.position})`,
            }))}
          />
        </div>

        <div>
          <FieldLabel required>
            {lang === 'en' ? 'Target Colleague' : '目标换班/顶班同事'}
          </FieldLabel>
          <AppSelect
            value={targetEmpId}
            onValueChange={(v) => {
              setTargetEmpId(v)
              setTargetAsgId('')
            }}
            placeholder={lang === 'en' ? 'Select colleague' : '请选择同事'}
            options={activeEmps
              .filter((e) => !selectedReq || e.id !== selectedReq.employeeId)
              .map((e) => ({
                value: e.id,
                label: `${e.name} (${e.empCode} · ${e.primaryPosition})`,
              }))}
          />
        </div>

        {kind === 'swap' ? (
          <div>
            <FieldLabel>
              {lang === 'en'
                ? 'Target Shift to Swap With (Optional)'
                : '对方互换班次（可选）'}
            </FieldLabel>
            <AppSelect
              value={targetAsgId}
              onValueChange={setTargetAsgId}
              placeholder={
                lang === 'en' ? 'One-way handoff if empty' : '留空则由对方直接承接'
              }
              options={[
                {
                  value: '',
                  label:
                    lang === 'en'
                      ? 'None (direct cover)'
                      : '不指定互换班次（单向承接）',
                },
                ...targetAssignments.map((a) => ({
                  value: a.id,
                  label: `${a.workDate} ${a.startTime}-${a.endTime} (${a.position})`,
                })),
              ]}
            />
          </div>
        ) : null}

        <div>
          <FieldLabel>{lang === 'en' ? 'Reason' : '换班事由'}</FieldLabel>
          <textarea
            className="sh-textarea"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={
              lang === 'en'
                ? 'Describe reason for supervisor review...'
                : '请说明换班或临时调班原因，供对方与主管确认'
            }
          />
        </div>
      </form>
    </RightDrawer>
  )
}
