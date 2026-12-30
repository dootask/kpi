import { useEffect, useState } from 'react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { UserPickerField } from '@/components/UserPickerField'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { DocumentItem, UserLite } from '@/lib/types'

export interface LoanGrantDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mode: 'physical' | 'electronic'
  doc: DocumentItem | null
  docs: DocumentItem[]
  onSaved: () => void
}

export function LoanGrantDrawer({
  open,
  onOpenChange,
  mode,
  doc,
  docs,
  onSaved,
}: LoanGrantDrawerProps) {
  const { t, locale } = useI18n()
  const displayMode = useFrozenSnapshot(mode, open) ?? 'physical'
  const displayDoc = useFrozenSnapshot(doc, open)

  const [selectedDocId, setSelectedDocId] = useState('')
  const [member, setMember] = useState<UserLite | null>(null)
  const [purpose, setPurpose] = useState('')
  const [dueDays, setDueDays] = useState('7')
  const [allowDownload, setAllowDownload] = useState(false)
  const [expireHours, setExpireHours] = useState('72')
  const [watermarkText, setWatermarkText] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    setSelectedDocId(doc?.id ?? docs[0]?.id ?? '')
    setMember(null)
    setPurpose('')
    setDueDays('7')
    setAllowDownload(false)
    setExpireHours('72')
    setWatermarkText('')
  }, [open, doc, docs])

  const handleSubmit = async () => {
    const targetId = selectedDocId || displayDoc?.id
    if (!targetId) return
    if (!purpose.trim()) {
      void showToast(
        'warning',
        locale === 'zh' ? '请填写用途说明' : 'Purpose is required',
      )
      return
    }
    setSubmitting(true)
    try {
      if (displayMode === 'physical') {
        await api.checkoutPhysical({
          document_id: targetId,
          borrower_id: member?.userid ?? 0,
          borrower_name: member?.nickname ?? '',
          purpose: purpose.trim(),
          due_days: Math.max(1, Number(dueDays) || 7),
        })
        void showToast(
          'success',
          locale === 'zh' ? '纸质原件已登记出柜' : 'Physical original checked out',
        )
      } else {
        if (!member?.userid) {
          void showToast(
            'warning',
            locale === 'zh' ? '请选择授权成员' : 'Select a grantee member',
          )
          setSubmitting(false)
          return
        }
        await api.createAccessGrant({
          document_id: targetId,
          grantee_id: member.userid,
          grantee_name: member.nickname,
          purpose: purpose.trim(),
          allow_download: allowDownload,
          expire_hours: Math.max(1, Number(expireHours) || 72),
          watermark_text: watermarkText.trim(),
        })
        void showToast(
          'success',
          locale === 'zh' ? '电子临时阅览授权已生效' : 'Electronic grant created',
        )
      }
      onSaved()
      onOpenChange(false)
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={
        displayMode === 'physical' ? t('checkoutPhysical') : t('grantElectronic')
      }
      description={
        displayMode === 'physical'
          ? locale === 'zh'
            ? '实体原件借出独立于电子权限，单件实物同时仅允许一笔在借'
            : 'Physical checkout is tracked separately from electronic access; max 1 active loan per original'
          : locale === 'zh'
            ? '为成员颁发限时水印副本阅览或下载权限，支持随时撤权'
            : 'Issue time-limited watermarked electronic viewing/download rights with instant revocation'
      }
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleSubmit}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white pl-hover-primary disabled:opacity-50"
          >
            {t('confirm')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '目标档案 *' : 'Target Document *'}
          </label>
          <AppSelect
            value={selectedDocId}
            onValueChange={setSelectedDocId}
            options={docs.map((d) => ({
              value: d.id,
              label: `${d.doc_no} · ${d.title}`,
            }))}
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {displayMode === 'physical'
              ? locale === 'zh'
                ? '借阅签领人（留空为本人）'
                : 'Borrower (defaults to yourself)'
              : locale === 'zh'
                ? '被授权成员 *'
                : 'Grantee Member *'}
          </label>
          <UserPickerField
            value={member}
            onChange={setMember}
            placeholder={
              locale === 'zh' ? '从组织架构选择成员' : 'Pick member from directory'
            }
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '用途说明 *' : 'Purpose *'}
          </label>
          <input
            type="text"
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
            placeholder={
              displayMode === 'physical'
                ? locale === 'zh'
                  ? '例如：工商变更 / 税务现场核验原件'
                  : 'e.g. On-site regulatory inspection'
                : locale === 'zh'
                  ? '例如：华东大区项目招投标资质核对'
                  : 'e.g. Bid qualification verification'
            }
            className="pl-input"
          />
        </div>

        {displayMode === 'physical' ? (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '预计借阅天数' : 'Loan Duration (Days)'}
            </label>
            <input
              type="number"
              min={1}
              max={90}
              value={dueDays}
              onChange={(e) => setDueDays(e.target.value)}
              className="pl-input tabular-nums"
            />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '有效期（小时）' : 'Expires In (Hours)'}
                </label>
                <AppSelect
                  value={expireHours}
                  onValueChange={setExpireHours}
                  options={[
                    { value: '24', label: locale === 'zh' ? '24 小时' : '24 Hours' },
                    { value: '72', label: locale === 'zh' ? '72 小时（3 天）' : '72 Hours (3d)' },
                    { value: '168', label: locale === 'zh' ? '7 天' : '7 Days' },
                    { value: '720', label: locale === 'zh' ? '30 天' : '30 Days' },
                  ]}
                />
              </div>
              <div className="flex items-end">
                <label className="flex h-10 md:h-8 pointer-coarse:h-10 w-full cursor-pointer items-center gap-2 rounded-[10px] md:rounded-lg bg-[var(--fill)] px-3 text-xs text-[var(--text)]">
                  <input
                    type="checkbox"
                    checked={allowDownload}
                    onChange={(e) => setAllowDownload(e.target.checked)}
                    className="accent-[var(--brand)]"
                  />
                  <span>{t('downloadAllowed')}</span>
                </label>
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh'
                  ? '自定义水印文案（留空自动生成姓名·用途·日期）'
                  : 'Watermark Text (auto-fills name, purpose, date if blank)'}
              </label>
              <input
                type="text"
                value={watermarkText}
                onChange={(e) => setWatermarkText(e.target.value)}
                className="pl-input"
              />
            </div>
          </>
        )}
      </div>
    </Drawer>
  )
}
