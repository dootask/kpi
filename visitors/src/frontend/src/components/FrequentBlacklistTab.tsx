import { useState } from 'react'
import {
  Bookmark,
  Plus,
  Send,
  ShieldAlert,
  ShieldBan,
  Trash2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Modal } from '@/components/Modal'
import { ApiError, visitorsApi } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  AuthUser,
  BlacklistLog,
  BlacklistMatchType,
  BlacklistRule,
  FrequentVisitor,
} from '@/lib/types'

export function FrequentBlacklistTab({
  currentUser,
  frequentVisitors,
  blacklistRules,
  blacklistLogs,
  onQuickInvite,
  onReload,
}: {
  currentUser: AuthUser | null
  frequentVisitors: Array<FrequentVisitor>
  blacklistRules: Array<BlacklistRule>
  blacklistLogs: Array<BlacklistLog>
  onQuickInvite: (fv: FrequentVisitor) => void
  onReload: () => void
}) {
  const { t } = useLocale()
  const [subTab, setSubTab] = useState<'frequent' | 'blacklist'>('frequent')

  // Add frequent visitor modal
  const [addFvOpen, setAddFvOpen] = useState(false)
  const [fvName, setFvName] = useState('')
  const [fvPhone, setFvPhone] = useState('')
  const [fvCompany, setFvCompany] = useState('')
  const [fvPlate, setFvPlate] = useState('')
  const [fvPurpose, setFvPurpose] = useState('')

  // Add blacklist modal
  const [addBlOpen, setAddBlOpen] = useState(false)
  const [blType, setBlType] = useState<BlacklistMatchType>('phone')
  const [blValue, setBlValue] = useState('')
  const [blReason, setBlReason] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const canManageBlacklist = Boolean(
    currentUser?.isAdmin || currentUser?.isReception,
  )

  const matchTypeLabel = (mt: BlacklistMatchType) => {
    switch (mt) {
      case 'phone':
        return t('matchTypePhone')
      case 'name':
        return t('matchTypeName')
      case 'id_no':
        return t('matchTypeIdNo')
      case 'company':
        return t('matchTypeCompany')
    }
  }

  const stageLabel = (stage: BlacklistLog['stage']) => {
    switch (stage) {
      case 'invite':
        return t('stageInvite')
      case 'public_register':
        return t('stagePublic')
      case 'checkin':
        return t('stageCheckin')
      case 'kiosk':
        return t('stageKiosk')
    }
  }

  const handleAddFrequent = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!fvName.trim() || !fvPhone.trim()) return
    setSubmitting(true)
    try {
      await visitorsApi.createFrequent({
        visitorName: fvName.trim(),
        visitorPhone: fvPhone.trim(),
        visitorCompany: fvCompany.trim(),
        plateNumber: fvPlate.trim(),
        defaultPurpose: fvPurpose.trim(),
      })
      void showToast('success', t('toastSavedFrequent'))
      setAddFvOpen(false)
      setFvName('')
      setFvPhone('')
      setFvCompany('')
      setFvPlate('')
      setFvPurpose('')
      onReload()
    } catch (err) {
      void showToast(
        'error',
        err instanceof ApiError ? err.message : '保存失败',
      )
    } finally {
      setSubmitting(false)
    }
  }

  const handleDeleteFrequent = async (fv: FrequentVisitor) => {
    const ok = await confirmAction({
      title: t('confirmDeleteFrequentTitle'),
      content: `${fv.visitorName} (${fv.visitorPhone})\n${t('confirmDeleteFrequentDesc')}`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await visitorsApi.deleteFrequent(fv.id)
      void showToast('success', t('toastDeleted'))
      onReload()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '删除失败')
    }
  }

  const handleAddBlacklist = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!blValue.trim()) return
    setSubmitting(true)
    try {
      await visitorsApi.createBlacklistRule({
        matchType: blType,
        matchValue: blValue.trim(),
        reason: blReason.trim(),
      })
      void showToast('success', t('toastRuleCreated'))
      setAddBlOpen(false)
      setBlValue('')
      setBlReason('')
      onReload()
    } catch (err) {
      void showToast(
        'error',
        err instanceof ApiError ? err.message : '添加失败',
      )
    } finally {
      setSubmitting(false)
    }
  }

  const handleToggleRule = async (rule: BlacklistRule) => {
    try {
      await visitorsApi.updateBlacklistRule(rule.id, { active: !rule.active })
      void showToast('success', t('toastRuleUpdated'))
      onReload()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '更新失败')
    }
  }

  const handleDeleteRule = async (rule: BlacklistRule) => {
    const ok = await confirmAction({
      title: t('confirmDeleteRuleTitle'),
      content: `${matchTypeLabel(rule.matchType)}: ${rule.matchValue}\n${t('confirmDeleteRuleDesc')}`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await visitorsApi.deleteBlacklistRule(rule.id)
      void showToast('success', t('toastDeleted'))
      onReload()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '删除失败')
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* 分段切换：严格同心圆角 rounded-[12px] p-0.5 + rounded-[10px] h-[28px] */}
        <div className="inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          <button
            type="button"
            onClick={() => setSubTab('frequent')}
            className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
              subTab === 'frequent'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={
              subTab === 'frequent'
                ? { boxShadow: 'var(--segment-shadow)' }
                : undefined
            }
          >
            <Bookmark className="h-3.5 w-3.5 shrink-0" />
            <span>{t('frequentTabTitle')}</span>
            <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none tabular-nums">
              <span>{frequentVisitors.length}</span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('blacklist')}
            className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
              subTab === 'blacklist'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={
              subTab === 'blacklist'
                ? { boxShadow: 'var(--segment-shadow)' }
                : undefined
            }
          >
            <ShieldBan className="h-3.5 w-3.5 shrink-0" />
            <span>{t('blacklistTabTitle')}</span>
            <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1 text-[11px] font-semibold leading-none text-[var(--danger-text)] tabular-nums">
              <span>{blacklistRules.length}</span>
            </span>
          </button>
        </div>

        {subTab === 'frequent' ? (
          <button
            type="button"
            onClick={() => setAddFvOpen(true)}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white vs-hover-primary whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span>{t('addFrequent')}</span>
          </button>
        ) : canManageBlacklist ? (
          <button
            type="button"
            onClick={() => setAddBlOpen(true)}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--danger)] px-3.5 text-xs font-medium text-white hover:bg-[var(--danger-hover)] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span>{t('addBlacklist')}</span>
          </button>
        ) : null}
      </div>

      {subTab === 'frequent' ? (
        <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
          <div className="border-b border-[var(--separator)] px-4 py-3 text-xs text-[var(--text-3)] md:px-5">
            {t('frequentTabDesc')}
          </div>
          {frequentVisitors.length === 0 ? (
            <div className="px-4 py-12 text-center text-xs text-[var(--text-3)]">
              {t('emptyFrequent')}
            </div>
          ) : (
            <div className="divide-y divide-[var(--separator)]">
              {frequentVisitors.map((fv) => (
                <div
                  key={fv.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 transition-colors vs-hover-block md:px-5"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[var(--text)]">
                        {fv.visitorName}
                      </span>
                      <span className="text-xs text-[var(--text-2)] tabular-nums">
                        {fv.visitorPhone}
                      </span>
                      <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)] tabular-nums">
                        {fv.visitCount} {t('visitTimesSuffix')}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-[var(--text-3)]">
                      {fv.visitorCompany ? <span>{fv.visitorCompany}</span> : null}
                      {fv.plateNumber ? <span>{fv.plateNumber}</span> : null}
                      {fv.defaultPurpose ? <span>{fv.defaultPurpose}</span> : null}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onQuickInvite(fv)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)] whitespace-nowrap"
                    >
                      <Send className="h-3.5 w-3.5 shrink-0" />
                      <span>{t('quickInvite')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteFrequent(fv)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                      aria-label={t('delete')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
            <div className="border-b border-[var(--separator)] px-4 py-3 text-xs text-[var(--text-3)] md:px-5">
              {t('blacklistTabDesc')}
            </div>
            {blacklistRules.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-[var(--text-3)]">
                {t('emptyBlacklist')}
              </div>
            ) : (
              <div className="divide-y divide-[var(--separator)]">
                {blacklistRules.map((r) => (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 transition-colors vs-hover-block md:px-5"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-2)]">
                          {matchTypeLabel(r.matchType)}
                        </span>
                        <span className="font-mono text-sm font-semibold text-[var(--text)]">
                          {r.matchValue}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            r.active
                              ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                              : 'bg-[var(--fill)] text-[var(--text-3)]'
                          }`}
                        >
                          {r.active ? t('ruleActive') : t('ruleDisabled')}
                        </span>
                        <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                          {t('hitCountPrefix')} {r.hitCount} {t('hitCountSuffix')}
                        </span>
                      </div>
                      <div className="text-xs text-[var(--text-2)]">
                        {r.reason}
                      </div>
                    </div>

                    {canManageBlacklist ? (
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={r.active}
                          onClick={() => void handleToggleRule(r)}
                          className="vs-switch"
                        />
                        <button
                          type="button"
                          onClick={() => void handleDeleteRule(r)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                          aria-label={t('delete')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 拦截审计日志 */}
          <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
            <div className="flex items-center gap-2 border-b border-[var(--separator)] px-4 py-3 md:px-5">
              <ShieldAlert className="h-4 w-4 text-[var(--danger-text)]" />
              <h3 className="text-sm font-semibold text-[var(--text)]">
                {t('blacklistLogsTitle')}
              </h3>
              <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1 text-[11px] font-semibold leading-none text-[var(--danger-text)] tabular-nums">
                <span>{blacklistLogs.length}</span>
              </span>
            </div>
            {blacklistLogs.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-[var(--text-3)]">
                {t('emptyBlacklistLogs')}
              </div>
            ) : (
              <div className="divide-y divide-[var(--separator)]">
                {blacklistLogs.map((l) => (
                  <div
                    key={l.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs md:px-5"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--danger-text)]">
                          {stageLabel(l.stage)}
                        </span>
                        <span className="font-semibold text-[var(--text)]">
                          {l.visitorName || '-'}
                        </span>
                        <span className="text-[var(--text-2)] tabular-nums">
                          {l.visitorPhone}
                        </span>
                        {l.visitorCompany ? (
                          <span className="text-[var(--text-3)]">
                            {l.visitorCompany}
                          </span>
                        ) : null}
                      </div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        {matchTypeLabel(l.matchType)}：{l.matchValue} · {l.reason}
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] text-[var(--text-3)] tabular-nums">
                      {l.createdAt.slice(0, 19).replace('T', ' ')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 新增常客弹窗 */}
      <Modal
        open={addFvOpen}
        onOpenChange={setAddFvOpen}
        title={t('addFrequent')}
        maxWidthClassName="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setAddFvOpen(false)}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)]"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              form="vs-fv-form"
              disabled={submitting}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white vs-hover-primary disabled:opacity-50"
            >
              {t('save')}
            </button>
          </>
        }
      >
        <form id="vs-fv-form" onSubmit={handleAddFrequent} className="space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('fieldVisitorName')} *
            </label>
            <input
              type="text"
              required
              value={fvName}
              onChange={(e) => setFvName(e.target.value)}
              className="vs-input"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('fieldVisitorPhone')} *
            </label>
            <input
              type="tel"
              required
              value={fvPhone}
              onChange={(e) => setFvPhone(e.target.value)}
              className="vs-input"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('fieldVisitorCompany')}
            </label>
            <input
              type="text"
              value={fvCompany}
              onChange={(e) => setFvCompany(e.target.value)}
              className="vs-input"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t('fieldPlateNumber')}
              </label>
              <input
                type="text"
                value={fvPlate}
                onChange={(e) => setFvPlate(e.target.value)}
                className="vs-input"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t('fieldPurpose')}
              </label>
              <input
                type="text"
                value={fvPurpose}
                onChange={(e) => setFvPurpose(e.target.value)}
                className="vs-input"
              />
            </div>
          </div>
        </form>
      </Modal>

      {/* 新增黑名单规则弹窗 */}
      <Modal
        open={addBlOpen}
        onOpenChange={setAddBlOpen}
        title={t('addBlacklist')}
        maxWidthClassName="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setAddBlOpen(false)}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)]"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              form="vs-bl-form"
              disabled={submitting}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--danger)] px-4 text-xs font-medium text-white hover:bg-[var(--danger-hover)] disabled:opacity-50"
            >
              {t('confirm')}
            </button>
          </>
        }
      >
        <form id="vs-bl-form" onSubmit={handleAddBlacklist} className="space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              匹配维度
            </label>
            <AppSelect
              value={blType}
              onValueChange={(v) => setBlType(v as BlacklistMatchType)}
              options={[
                { value: 'phone', label: t('matchTypePhone') },
                { value: 'name', label: t('matchTypeName') },
                { value: 'id_no', label: t('matchTypeIdNo') },
                { value: 'company', label: t('matchTypeCompany') },
              ]}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              拦截值 *
            </label>
            <input
              type="text"
              required
              value={blValue}
              onChange={(e) => setBlValue(e.target.value)}
              placeholder={t('matchValuePlaceholder')}
              className="vs-input"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              拦截原因
            </label>
            <textarea
              value={blReason}
              onChange={(e) => setBlReason(e.target.value)}
              rows={3}
              placeholder={t('blacklistReasonPlaceholder')}
              className="vs-textarea"
            />
          </div>
        </form>
      </Modal>
    </div>
  )
}
