import { useState } from 'react'
import { AppSelect } from '@/components/AppSelect'
import { DrawerShell } from '@/components/DrawerShell'
import { csApi } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'

export default function ScorecardFormDrawer({
  open,
  onClose,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  onCreated: () => void
}) {
  const { t } = useLocale()
  const [segment, setSegment] = useState('enterprise')
  const [title, setTitle] = useState('')
  const [wActivity, setWActivity] = useState('40')
  const [wAdoption, setWAdoption] = useState('25')
  const [wSupport, setWSupport] = useState('20')
  const [wFeedback, setWFeedback] = useState('15')
  const [greenMin, setGreenMin] = useState('80')
  const [yellowMin, setYellowMin] = useState('60')
  const [minCoverage, setMinCoverage] = useState('80')
  const [fActivity, setFActivity] = useState('30')
  const [fAdoption, setFAdoption] = useState('30')
  const [fSupport, setFSupport] = useState('30')
  const [fFeedback, setFFeedback] = useState('60')
  const [submitting, setSubmitting] = useState(false)

  const sum =
    (parseInt(wActivity, 10) || 0) +
    (parseInt(wAdoption, 10) || 0) +
    (parseInt(wSupport, 10) || 0) +
    (parseInt(wFeedback, 10) || 0)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (sum !== 100) {
      void showToast(
        'warning',
        t(`四维权重合计必须为 100%（当前 ${sum}%）`, `Weights must sum to 100% (currently ${sum}%)`),
      )
      return
    }
    setSubmitting(true)
    try {
      await csApi.createScorecardDraft({
        segment,
        title: title.trim() || undefined,
        weights: {
          activity: parseInt(wActivity, 10) || 0,
          adoption: parseInt(wAdoption, 10) || 0,
          support: parseInt(wSupport, 10) || 0,
          feedback: parseInt(wFeedback, 10) || 0,
        },
        green_min: parseInt(greenMin, 10) || 80,
        yellow_min: parseInt(yellowMin, 10) || 60,
        min_coverage_pct: parseInt(minCoverage, 10) || 80,
        freshness_days: {
          activity: parseInt(fActivity, 10) || 30,
          adoption: parseInt(fAdoption, 10) || 30,
          support: parseInt(fSupport, 10) || 30,
          feedback: parseInt(fFeedback, 10) || 60,
        },
      })
      void showToast('success', t('评分卡草稿已创建，发布后生效且不改写历史快照', 'Scorecard draft created'))
      setTitle('')
      onCreated()
      onClose()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={t('新建版本化健康度评分卡', 'New Health Scorecard Version')}
      subtitle={t(
        '权重总和严格等于 100%，发版后不影响已冻结的历史快照',
        'Weights must sum strictly to 100%; publishing never mutates historical snapshots',
      )}
      footer={
        <div className="flex items-center justify-between gap-2">
          <span
            className={`text-xs font-medium tabular-nums ${
              sum === 100 ? 'text-[var(--primary-text)]' : 'text-[var(--danger-text)]'
            }`}
          >
            {t(`权重合计：${sum}%`, `Weight Sum: ${sum}%`)}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-10 md:h-8 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] cs-hover-fill"
            >
              {t('取消', 'Cancel')}
            </button>
            <button
              type="submit"
              form="cs-scorecard-form"
              disabled={submitting || sum !== 100}
              className="h-10 md:h-8 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white cs-hover-primary disabled:opacity-50"
            >
              {submitting ? t('保存中...', 'Saving...') : t('创建草稿', 'Create Draft')}
            </button>
          </div>
        </div>
      }
    >
      <form id="cs-scorecard-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('适用客户分层', 'Target Segment')}
            </label>
            <AppSelect
              value={segment}
              onValueChange={setSegment}
              options={[
                { value: 'enterprise', label: t('大客户 (Enterprise)', 'Enterprise') },
                { value: 'growth', label: t('成长型 (Growth)', 'Growth') },
                { value: 'smb', label: t('标准版 (SMB)', 'SMB') },
              ]}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('版本标题', 'Title')}
            </label>
            <input
              className="cs-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('例如：大客户 2027 评分卡', 'e.g. Enterprise 2027 Scorecard')}
            />
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold text-[var(--text)]">
            {t('维度权重分配（%）', 'Dimension Weights (%)')}
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs text-[var(--text-2)]">{t('活跃度 (activity)', 'Activity')}</label>
              <input type="number" className="cs-input" value={wActivity} onChange={(e) => setWActivity(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-[var(--text-2)]">{t('关键采用 (adoption)', 'Adoption')}</label>
              <input type="number" className="cs-input" value={wAdoption} onChange={(e) => setWAdoption(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-[var(--text-2)]">{t('支持负担 (support)', 'Support')}</label>
              <input type="number" className="cs-input" value={wSupport} onChange={(e) => setWSupport(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-[var(--text-2)]">{t('客户反馈 (feedback)', 'Feedback')}</label>
              <input type="number" className="cs-input" value={wFeedback} onChange={(e) => setWFeedback(e.target.value)} />
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold text-[var(--text)]">
            {t('灯色阈值与最低覆盖度门禁', 'Band Thresholds & Min Coverage')}
          </p>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-xs text-[var(--text-2)]">{t('绿灯下限', 'Green Min')}</label>
              <input type="number" className="cs-input" value={greenMin} onChange={(e) => setGreenMin(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-[var(--text-2)]">{t('黄灯下限', 'Yellow Min')}</label>
              <input type="number" className="cs-input" value={yellowMin} onChange={(e) => setYellowMin(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-[var(--text-2)]">{t('覆盖度门禁%', 'Min Cov %')}</label>
              <input type="number" className="cs-input" value={minCoverage} onChange={(e) => setMinCoverage(e.target.value)} />
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold text-[var(--text)]">
            {t('指标新鲜度窗口（天，超期即判缺数）', 'Freshness Windows (Days)')}
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs text-[var(--text-2)]">{t('活跃度天数', 'Activity Days')}</label>
              <input type="number" className="cs-input" value={fActivity} onChange={(e) => setFActivity(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-[var(--text-2)]">{t('关键采用天数', 'Adoption Days')}</label>
              <input type="number" className="cs-input" value={fAdoption} onChange={(e) => setFAdoption(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-[var(--text-2)]">{t('支持负担天数', 'Support Days')}</label>
              <input type="number" className="cs-input" value={fSupport} onChange={(e) => setFSupport(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-[var(--text-2)]">{t('客户反馈天数', 'Feedback Days')}</label>
              <input type="number" className="cs-input" value={fFeedback} onChange={(e) => setFFeedback(e.target.value)} />
            </div>
          </div>
        </div>
      </form>
    </DrawerShell>
  )
}
