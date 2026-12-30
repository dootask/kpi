import React, { useEffect, useState } from 'react'
import { CalendarClock, FileText, Lock, Send, ShieldAlert } from 'lucide-react'
import { api } from '@/lib/api'
import { hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { ExternalPortalData } from '@/lib/types'
import {
  AppLogoMark,
  PrimaryButton,
  StatusPill,
  deadlineStatusTone,
} from '@/components/CommonUI'
import { AppSelect } from '@/components/AppSelect'

export default function ExternalPortalPage({ token }: { token: string }) {
  const { lang, t } = useI18n()
  const [data, setData] = useState<ExternalPortalData | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [subType, setSubType] = useState('receipt')
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await api.getExternalPortal(token)
      setData(res)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : lang === 'zh'
            ? '链接无效、已过期或已被撤销'
            : 'Link is invalid, expired, or revoked',
      )
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [token])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return
    setSubmitting(true)
    try {
      await api.submitExternalItem(token, {
        submissionType: subType,
        title: title.trim(),
        content: content.trim(),
      })
      setTitle('')
      setContent('')
      await hostToast(
        'success',
        lang === 'zh' ? '回执/意见已提交至案件协作空间' : 'Submission uploaded',
      )
      await load()
    } catch (err) {
      await hostToast('error', err instanceof Error ? err.message : '提交失败')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="min-h-dvh bg-[var(--canvas)] text-[var(--text)]">
      <div className="mx-auto max-w-4xl px-4 py-6 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <AppLogoMark size={30} />
            <div>
              <div className="text-[15px] font-semibold">
                {lang === 'zh' ? '外部律师受限协作空间' : 'External Counsel Scoped Portal'}
              </div>
              <div className="text-xs text-[var(--text-3)]">
                {lang === 'zh'
                  ? '仅展示授权范围内文书与期限 · 内部策略笔记严格隔离'
                  : 'Scoped read/upload workspace · Internal strategy strictly isolated'}
              </div>
            </div>
          </div>
          <StatusPill label={lang === 'zh' ? '短期受限空间' : 'Scoped'} tone="info" />
        </div>

        {loading ? (
          <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-sm text-[var(--text-3)]">
            {t('loading')}
          </div>
        ) : error || !data ? (
          <div className="rounded-2xl bg-[var(--block)] p-8 text-center space-y-2">
            <ShieldAlert className="mx-auto h-8 w-8 text-[var(--danger-text)]" />
            <div className="text-sm font-semibold text-[var(--danger-text)]">
              {error || (lang === 'zh' ? '访问受限' : 'Access Denied')}
            </div>
            <p className="text-xs text-[var(--text-3)]">
              {lang === 'zh'
                ? '请联系案件主办律师重新签发有效的短期协作链接。'
                : 'Please contact lead counsel for a new time-limited access link.'}
            </p>
          </div>
        ) : (
          <>
            <div className="rounded-2xl bg-[var(--block)] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-mono text-[var(--text-3)]">
                    {data.case.caseNo}
                    {data.case.externalDocketNo ? ` · ${data.case.externalDocketNo}` : ''}
                  </div>
                  <h1 className="mt-0.5 text-base font-semibold">{data.case.title}</h1>
                </div>
                <StatusPill label={data.case.jurisdiction} tone="neutral" />
              </div>
              <p className="text-[13px] text-[var(--text-2)]">{data.case.summary}</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-3)]">
                <span>
                  {lang === 'zh' ? '受邀律师：' : 'Counsel: '}
                  <b className="text-[var(--text)]">{data.grant.counselName}</b> ({data.grant.firmName})
                </span>
                <span>
                  {lang === 'zh' ? '受理机构：' : 'Forum: '}
                  {data.case.forum || '-'}
                </span>
                <span>
                  {lang === 'zh' ? '开庭日：' : 'Hearing: '}
                  <span className="tabular-nums">{data.case.hearingDate || '-'}</span>
                </span>
                <span>
                  {lang === 'zh' ? '授权有效期至：' : 'Expires: '}
                  <span className="tabular-nums">{data.grant.expiresAt.slice(0, 10)}</span>
                </span>
              </div>
              <div className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 py-1 text-[11px] text-[var(--text-2)]">
                <Lock className="h-3.5 w-3.5" />
                {lang === 'zh'
                  ? '内部法务策略笔记与非授权文书已自动屏蔽'
                  : 'Internal strategy notes and non-shared documents are strictly hidden'}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-2xl bg-[var(--block)] p-5 space-y-3">
                <div className="flex items-center gap-1.5 text-sm font-semibold">
                  <FileText className="h-4 w-4 text-[var(--primary-text)]" />
                  {lang === 'zh' ? '授权查阅文书' : 'Authorized Documents'}
                </div>
                {data.documents.length === 0 ? (
                  <p className="text-xs text-[var(--text-3)]">
                    {lang === 'zh' ? '暂无开放文书' : 'No shared documents'}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {data.documents.map((d) => (
                      <div key={d.id} className="rounded-xl bg-[var(--block-2)] p-3 text-xs space-y-1">
                        <div className="font-semibold text-[var(--text)]">
                          {d.docNo} · {d.title}
                        </div>
                        <div className="text-[var(--text-3)]">
                          Rev {d.currentRevisionNo} · {t(`doc_status_${d.status}`)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl bg-[var(--block)] p-5 space-y-3">
                <div className="flex items-center gap-1.5 text-sm font-semibold">
                  <CalendarClock className="h-4 w-4 text-[var(--info-text)]" />
                  {lang === 'zh' ? '关键程序期限' : 'Key Procedural Deadlines'}
                </div>
                <div className="space-y-2">
                  {data.deadlines.map((dl) => (
                    <div key={dl.id} className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs">
                      <div className="min-w-0">
                        <div className="font-medium truncate">{dl.title}</div>
                        <div className="text-[var(--text-3)] tabular-nums">{dl.effectiveDueDate}</div>
                      </div>
                      <StatusPill label={t(`dl_${dl.status}`)} tone={deadlineStatusTone(dl.status)} />
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <form
              onSubmit={handleSubmit}
              className="rounded-2xl bg-[var(--block)] p-5 space-y-3"
            >
              <div className="text-sm font-semibold">
                {lang === 'zh' ? '提交立案回执 / 法律意见' : 'Upload Receipt or Legal Opinion'}
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <AppSelect
                  value={subType}
                  onValueChange={setSubType}
                  options={[
                    { value: 'receipt', label: lang === 'zh' ? '法院/仲裁立案回执' : 'Filing Receipt' },
                    { value: 'opinion', label: lang === 'zh' ? '出庭与代理意见' : 'Counsel Opinion' },
                    { value: 'evidence_draft', label: lang === 'zh' ? '补充证据草案' : 'Evidence Draft' },
                  ]}
                />
                <input
                  className="lc-input md:col-span-2"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={lang === 'zh' ? '回执或意见标题 *' : 'Submission title *'}
                  required
                />
              </div>
              <textarea
                className="lc-textarea"
                rows={3}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder={lang === 'zh' ? '填写窗口提交回执编号、庭审纪要或代理意见…' : 'Receipt details or counsel notes...'}
              />
              <div className="flex justify-end">
                <PrimaryButton type="submit" disabled={submitting}>
                  <Send className="h-3.5 w-3.5" />
                  {submitting ? t('loading') : lang === 'zh' ? '提交至法务工作台' : 'Submit'}
                </PrimaryButton>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  )
}
