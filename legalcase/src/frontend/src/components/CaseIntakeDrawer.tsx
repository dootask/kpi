import React, { useState } from 'react'
import { Plus, Trash2, ShieldAlert } from 'lucide-react'
import { api } from '@/lib/api'
import { hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { AppSelect } from './AppSelect'
import { PrimaryButton, RightDrawer, SecondaryButton } from './CommonUI'
import type { CaseItem } from '@/lib/types'

interface PartyDraft {
  role: string
  name: string
  entityType: string
  identifier: string
  isAdverse: boolean
}

export default function CaseIntakeDrawer({
  open,
  onClose,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  onCreated: (created: CaseItem) => void
}) {
  const { t, lang } = useI18n()
  const [title, setTitle] = useState('')
  const [caseNo, setCaseNo] = useState('')
  const [externalDocketNo, setExternalDocketNo] = useState('')
  const [caseType, setCaseType] = useState('labor')
  const [jurisdiction, setJurisdiction] = useState('中国大陆')
  const [forum, setForum] = useState('')
  const [amountYuan, setAmountYuan] = useState('')
  const [currency, setCurrency] = useState('CNY')
  const [priority, setPriority] = useState('normal')
  const [privilegeLevel, setPrivilegeLevel] = useState('confidential')
  const [hearingDate, setHearingDate] = useState('')
  const [urgentDeadline, setUrgentDeadline] = useState('')
  const [summary, setSummary] = useState('')
  const [strategyNotes, setStrategyNotes] = useState('')
  const [parties, setParties] = useState<PartyDraft[]>([
    {
      role: 'applicant',
      name: '星河科技',
      entityType: 'company',
      identifier: '',
      isAdverse: false,
    },
    {
      role: 'respondent',
      name: '',
      entityType: 'company',
      identifier: '',
      isAdverse: true,
    },
  ])
  const [submitting, setSubmitting] = useState(false)

  const addParty = () => {
    setParties((prev) => [
      ...prev,
      {
        role: 'third_party',
        name: '',
        entityType: 'company',
        identifier: '',
        isAdverse: false,
      },
    ])
  }

  const updateParty = (idx: number, patch: Partial<PartyDraft>) => {
    setParties((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
    )
  }

  const removeParty = (idx: number) => {
    setParties((prev) => prev.filter((_, i) => i !== idx))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) {
      await hostToast(
        'warning',
        lang === 'zh' ? '请填写案件标题' : 'Case title is required',
      )
      return
    }
    setSubmitting(true)
    try {
      const yuanNum = Number(amountYuan || '0')
      const cents = Number.isFinite(yuanNum) && yuanNum > 0 ? Math.round(yuanNum * 100) : 0
      const idemKey = `intake_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
      const res = await api.createCase(
        {
          caseNo: caseNo.trim(),
          externalDocketNo: externalDocketNo.trim(),
          title: title.trim(),
          summary: summary.trim(),
          caseType,
          jurisdiction,
          forum: forum.trim(),
          disputeAmountCents: cents,
          currency,
          priority,
          privilegeLevel,
          strategyNotes: strategyNotes.trim(),
          hearingDate: hearingDate.trim(),
          urgentDeadline: urgentDeadline.trim(),
          parties: parties.filter((p) => p.name.trim() !== ''),
        },
        idemKey,
      )
      if (res.conflictCheck?.status === 'hit') {
        await hostToast(
          'warning',
          lang === 'zh'
            ? `利益冲突命中（${res.conflictCheck.matchedCaseNo}），案件已自动冻结等待合规审查`
            : `Conflict hit (${res.conflictCheck.matchedCaseNo}); matter placed on hold`,
        )
      } else {
        await hostToast(
          'success',
          lang === 'zh'
            ? `已创建案件 ${res.case.caseNo} 并通过利益冲突初筛`
            : `Matter ${res.case.caseNo} created & conflict cleared`,
        )
      }
      setTitle('')
      setCaseNo('')
      setExternalDocketNo('')
      setSummary('')
      setStrategyNotes('')
      setAmountYuan('')
      setHearingDate('')
      setUrgentDeadline('')
      onCreated(res.case)
      onClose()
    } catch (err) {
      await hostToast('error', err instanceof Error ? err.message : '提交失败')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={lang === 'zh' ? '新建案件立项申请' : 'New Matter Intake'}
      subtitle={
        lang === 'zh'
          ? '提交后系统将自动执行全库当事人利益冲突筛查'
          : 'Automatic conflict-of-interest screening runs upon submission'
      }
      widthClass="md:w-[600px]"
      footer={
        <>
          <SecondaryButton onClick={onClose}>{t('cancel')}</SecondaryButton>
          <PrimaryButton
            disabled={submitting}
            onClick={() => {
              const form = document.getElementById('lc-intake-form') as HTMLFormElement | null
              form?.requestSubmit()
            }}
          >
            {submitting
              ? t('loading')
              : lang === 'zh'
                ? '提交并执行冲突检查'
                : 'Submit & Screen Conflicts'}
          </PrimaryButton>
        </>
      }
    >
      <form id="lc-intake-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '案件标题 *' : 'Matter Title *'}
          </label>
          <input
            className="lc-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={
              lang === 'zh'
                ? '例：华南区劳动争议：星河科技与张某竞业限制纠纷'
                : 'e.g. Regional commercial contract dispute'
            }
            required
          />
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '内部案件号（留空自动生成）' : 'Internal Case No. (auto)'}
            </label>
            <input
              className="lc-input"
              value={caseNo}
              onChange={(e) => setCaseNo(e.target.value)}
              placeholder="LC-2026-0101"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '法院/仲裁外部案号（独立维护）' : 'External Docket No.'}
            </label>
            <input
              className="lc-input"
              value={externalDocketNo}
              onChange={(e) => setExternalDocketNo(e.target.value)}
              placeholder={lang === 'zh' ? '例：（2026）粤01民初...' : 'Court/Tribunal docket'}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '案件类型' : 'Matter Type'}
            </label>
            <AppSelect
              value={caseType}
              onValueChange={setCaseType}
              options={[
                { value: 'labor', label: t('type_labor') },
                { value: 'contract', label: t('type_contract') },
                { value: 'ip', label: t('type_ip') },
                { value: 'commercial', label: t('type_commercial') },
                { value: 'compliance', label: t('type_compliance') },
                { value: 'dispute', label: t('type_dispute') },
              ]}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '适用法域' : 'Jurisdiction'}
            </label>
            <AppSelect
              value={jurisdiction}
              onValueChange={setJurisdiction}
              options={[
                { value: '中国大陆', label: '中国大陆' },
                { value: '香港', label: '香港' },
                { value: '新加坡', label: '新加坡' },
                { value: '美国加州', label: '美国加州' },
              ]}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '特权保密级别' : 'Privilege Level'}
            </label>
            <AppSelect
              value={privilegeLevel}
              onValueChange={setPrivilegeLevel}
              options={[
                { value: 'standard', label: t('priv_standard') },
                { value: 'confidential', label: t('priv_confidential') },
                { value: 'work_product', label: t('priv_work_product') },
                { value: 'attorney_client', label: t('priv_attorney_client') },
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="space-y-1.5 md:col-span-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '争议金额（元）' : 'Dispute Amount'}
            </label>
            <input
              type="number"
              min="0"
              className="lc-input tabular-nums"
              value={amountYuan}
              onChange={(e) => setAmountYuan(e.target.value)}
              placeholder="680000"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '币种' : 'Currency'}
            </label>
            <AppSelect
              value={currency}
              onValueChange={setCurrency}
              options={[
                { value: 'CNY', label: 'CNY (¥)' },
                { value: 'HKD', label: 'HKD (HK$)' },
                { value: 'USD', label: 'USD ($)' },
              ]}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '紧急程度' : 'Priority'}
            </label>
            <AppSelect
              value={priority}
              onValueChange={setPriority}
              options={[
                { value: 'normal', label: lang === 'zh' ? '常规' : 'Normal' },
                { value: 'high', label: lang === 'zh' ? '高优先' : 'High' },
                { value: 'urgent', label: lang === 'zh' ? '紧急' : 'Urgent' },
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="space-y-1.5 md:col-span-1 min-w-0">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '受理法院/仲裁机构' : 'Forum / Tribunal'}
            </label>
            <input
              className="lc-input"
              value={forum}
              onChange={(e) => setForum(e.target.value)}
              placeholder={lang === 'zh' ? '例：天河区仲裁委' : 'Court / Tribunal'}
            />
          </div>
          <div className="space-y-1.5 min-w-0">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '紧急期限' : 'Urgent Deadline'}
            </label>
            <input
              type="date"
              className="lc-input"
              value={urgentDeadline}
              onChange={(e) => setUrgentDeadline(e.target.value)}
            />
          </div>
          <div className="space-y-1.5 min-w-0">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '计划开庭日' : 'Hearing Date'}
            </label>
            <input
              type="date"
              className="lc-input"
              value={hearingDate}
              onChange={(e) => setHearingDate(e.target.value)}
            />
          </div>
        </div>

        {/* Parties builder (drives automatic conflict-of-interest screening) */}
        <div className="space-y-2 pt-2 border-t border-[var(--separator)]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <ShieldAlert className="h-4 w-4 text-[var(--warning-text)]" />
              <span className="text-xs font-semibold text-[var(--text)]">
                {lang === 'zh'
                  ? '当事人主体（用于利益冲突自动比对）'
                  : 'Parties (Conflict Screening Targets)'}
              </span>
            </div>
            <SecondaryButton size="sm" onClick={addParty}>
              <Plus className="h-3.5 w-3.5" />
              {lang === 'zh' ? '添加主体' : 'Add Party'}
            </SecondaryButton>
          </div>
          <div className="space-y-2">
            {parties.map((p, idx) => (
              <div
                key={idx}
                className="grid grid-cols-1 gap-2 rounded-xl bg-[var(--block-2)] p-2.5 md:grid-cols-12 md:items-center"
              >
                <div className="md:col-span-3">
                  <AppSelect
                    value={p.role}
                    onValueChange={(v) =>
                      updateParty(idx, {
                        role: v,
                        isAdverse: v === 'respondent' || v === 'defendant',
                      })
                    }
                    options={[
                      { value: 'applicant', label: lang === 'zh' ? '申请人' : 'Applicant' },
                      { value: 'plaintiff', label: lang === 'zh' ? '原告' : 'Plaintiff' },
                      { value: 'respondent', label: lang === 'zh' ? '被申请人(对方)' : 'Respondent' },
                      { value: 'defendant', label: lang === 'zh' ? '被告(对方)' : 'Defendant' },
                      { value: 'third_party', label: lang === 'zh' ? '第三人' : 'Third Party' },
                    ]}
                  />
                </div>
                <div className="md:col-span-4">
                  <input
                    className="lc-input"
                    value={p.name}
                    onChange={(e) => updateParty(idx, { name: e.target.value })}
                    placeholder={lang === 'zh' ? '主体名称（如：启明智造）' : 'Party name'}
                  />
                </div>
                <div className="md:col-span-3">
                  <input
                    className="lc-input"
                    value={p.identifier}
                    onChange={(e) => updateParty(idx, { identifier: e.target.value })}
                    placeholder={lang === 'zh' ? '信用代码/证件' : 'Entity ID'}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 md:col-span-2 md:justify-end">
                  <label className="inline-flex items-center gap-1 text-xs text-[var(--text-2)] whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={p.isAdverse}
                      onChange={(e) =>
                        updateParty(idx, { isAdverse: e.target.checked })
                      }
                      className="accent-[var(--brand)]"
                    />
                    {lang === 'zh' ? '对立' : 'Adv.'}
                  </label>
                  {parties.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => removeParty(idx)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                      aria-label="Remove party"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '案情摘要' : 'Matter Summary'}
          </label>
          <textarea
            className="lc-textarea"
            rows={3}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder={
              lang === 'zh'
                ? '简述争议焦点、核心诉求及背景事实…'
                : 'Key facts, claims, and procedural posture...'
            }
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh'
              ? '内部策略笔记（外部律师与冲突冻结期间自动隔离）'
              : 'Internal Strategy Notes (Isolated from External Counsel)'}
          </label>
          <textarea
            className="lc-textarea"
            rows={3}
            value={strategyNotes}
            onChange={(e) => setStrategyNotes(e.target.value)}
            placeholder={
              lang === 'zh'
                ? '仅限具备特权权限的内部法务查阅，如和解底线、风险评估…'
                : 'Privileged legal strategy and settlement limits...'
            }
          />
        </div>
      </form>
    </RightDrawer>
  )
}
