import React, { useEffect, useState } from 'react'
import { api, ApiError } from '@/lib/api'
import { hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { PolicyRecord } from '@/lib/types'
import { AppSelect } from './AppSelect'
import {
  FieldLabel,
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
} from './CommonUI'

export default function PolicyDrawer({
  open,
  onClose,
  basePolicy,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  basePolicy: PolicyRecord | null
  onSaved: () => void
}) {
  const { t, lang } = useI18n()
  const displayBase = useFrozenSnapshot(basePolicy, open)

  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [productCategory, setProductCategory] = useState('空调')
  const [productModel, setProductModel] = useState('')
  const [region, setRegion] = useState('全国')
  const [channel, setChannel] = useState('全渠道')
  const [durationMonths, setDurationMonths] = useState('24')
  const [maxAuthYuan, setMaxAuthYuan] = useState('1200')
  const [maxVisits, setMaxVisits] = useState('2')
  const [repeatWindowDays, setRepeatWindowDays] = useState('90')
  const [effectiveFrom, setEffectiveFrom] = useState('2026-06-01')
  const [usageConditions, setUsageConditions] = useState('')
  const [exclusionsText, setExclusionsText] = useState(
    '人为损坏, 非授权拆机, 雷击或电压异常',
  )
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    if (basePolicy) {
      setCode(basePolicy.code)
      setName(`${basePolicy.name}（v${basePolicy.version + 1}）`)
      setProductCategory(basePolicy.productCategory)
      setProductModel(basePolicy.productModel)
      setRegion(basePolicy.region)
      setChannel(basePolicy.channel)
      setDurationMonths(String(basePolicy.durationMonths))
      setMaxAuthYuan(String(Math.round(basePolicy.maxAuthAmountCents / 100)))
      setMaxVisits(String(basePolicy.maxVisits))
      setRepeatWindowDays(String(basePolicy.repeatWindowDays))
      setEffectiveFrom(new Date().toISOString().slice(0, 10))
      setUsageConditions(basePolicy.usageConditions)
      setExclusionsText(basePolicy.exclusions.join(', '))
      setNotes('')
    } else {
      setCode('POL-')
      setName('')
      setProductCategory('空调')
      setProductModel('')
      setRegion('全国')
      setChannel('全渠道')
      setDurationMonths('24')
      setMaxAuthYuan('1200')
      setMaxVisits('2')
      setRepeatWindowDays('90')
      setEffectiveFrom(new Date().toISOString().slice(0, 10))
      setUsageConditions('家用正常使用，保留购机发票或电子订单凭证')
      setExclusionsText('人为损坏, 非授权拆机, 雷击或电压异常')
      setNotes('')
    }
  }, [open, basePolicy])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!code.trim() || !name.trim()) {
      await hostToast(
        'warning',
        lang === 'zh' ? '请填写政策编码与名称' : 'Policy code and name are required',
      )
      return
    }
    setSubmitting(true)
    try {
      const payload = {
        code: code.trim().toUpperCase(),
        name: name.trim(),
        productCategory: productCategory.trim(),
        productModel: productModel.trim(),
        region,
        channel,
        durationMonths: Number(durationMonths) || 12,
        maxAuthAmountCents: Math.round((Number(maxAuthYuan) || 0) * 100),
        maxVisits: Number(maxVisits) || 2,
        repeatWindowDays: Number(repeatWindowDays) || 90,
        effectiveFrom,
        usageConditions: usageConditions.trim(),
        exclusions: exclusionsText
          .split(/[,，]/)
          .map((s) => s.trim())
          .filter(Boolean),
        notes: notes.trim(),
      }
      if (basePolicy) {
        await api.createPolicyVersion(basePolicy.id, payload)
        await hostToast(
          'success',
          lang === 'zh'
            ? `已发布冻结新版本 ${basePolicy.code} v${basePolicy.version + 1}（历史资格判定不受影响）`
            : `Published frozen version v${basePolicy.version + 1}`,
        )
      } else {
        await api.createPolicy(payload)
        await hostToast(
          'success',
          lang === 'zh' ? '已发布冻结保修政策' : 'Warranty policy created',
        )
      }
      onSaved()
      onClose()
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : String(err)
      await hostToast('error', msg)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={
        displayBase
          ? lang === 'zh'
            ? `发布政策新版本 · ${displayBase.code} v${displayBase.version + 1}`
            : `Publish New Version · ${displayBase.code} v${displayBase.version + 1}`
          : lang === 'zh'
            ? '新建保修政策'
            : 'New Warranty Policy'
      }
      subtitle={t('frozenTip')}
      footer={
        <>
          <SecondaryButton onClick={onClose} disabled={submitting}>
            {t('cancel')}
          </SecondaryButton>
          <PrimaryButton
            onClick={() => {
              const form = document.getElementById(
                'wr-policy-form',
              ) as HTMLFormElement | null
              form?.requestSubmit()
            }}
            disabled={submitting}
          >
            {submitting ? t('saving') : t('submit')}
          </PrimaryButton>
        </>
      }
    >
      <form id="wr-policy-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-xl bg-[var(--info-soft)] px-3.5 py-2.5 text-xs text-[var(--info-text)]">
          {lang === 'zh'
            ? '政策版本按生效日不可变冻结。后续版本变更仅对新核验生效，历史案件资格记录永久保留原版本快照。'
            : 'Policy versions freeze on effective date. Newer versions never retroactively mutate prior eligibility records.'}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel required>
              {lang === 'zh' ? '政策编码' : 'Policy Code'}
            </FieldLabel>
            <input
              className="wr-input"
              value={code}
              disabled={Boolean(displayBase)}
              onChange={(e) => setCode(e.target.value)}
              placeholder="POL-HVAC-24M"
            />
          </div>
          <div className="min-w-0">
            <FieldLabel required>
              {lang === 'zh' ? '生效日期' : 'Effective From'}
            </FieldLabel>
            <input
              type="date"
              className="wr-input"
              value={effectiveFrom}
              onChange={(e) => setEffectiveFrom(e.target.value)}
            />
          </div>
        </div>

        <div>
          <FieldLabel required>
            {lang === 'zh' ? '政策名称' : 'Policy Name'}
          </FieldLabel>
          <input
            className="wr-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={lang === 'zh' ? '家用空调 24 个月整机保修政策' : '24-month standard warranty'}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel>{lang === 'zh' ? '产品品类' : 'Category'}</FieldLabel>
            <input
              className="wr-input"
              value={productCategory}
              onChange={(e) => setProductCategory(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel>{lang === 'zh' ? '适用型号' : 'Model'}</FieldLabel>
            <input
              className="wr-input"
              value={productModel}
              onChange={(e) => setProductModel(e.target.value)}
              placeholder="KFR-35GW / KFR-50GW"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel>{lang === 'zh' ? '适用区域' : 'Region'}</FieldLabel>
            <AppSelect
              value={region}
              onValueChange={setRegion}
              options={[
                { value: '全国', label: '全国' },
                { value: '华南区', label: '华南区' },
                { value: '华东区', label: '华东区' },
                { value: '华北区', label: '华北区' },
              ]}
            />
          </div>
          <div>
            <FieldLabel>{lang === 'zh' ? '适用渠道' : 'Channel'}</FieldLabel>
            <AppSelect
              value={channel}
              onValueChange={setChannel}
              options={[
                { value: '全渠道', label: '全渠道' },
                { value: '线上旗舰店', label: '线上旗舰店' },
                { value: '线下直营店', label: '线下直营店' },
                { value: '工程渠道', label: '工程渠道' },
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <FieldLabel required>
              {lang === 'zh' ? '保修月数' : 'Months'}
            </FieldLabel>
            <input
              type="number"
              min={1}
              max={240}
              className="wr-input"
              value={durationMonths}
              onChange={(e) => setDurationMonths(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel>{lang === 'zh' ? '重复窗口(天)' : 'Repeat Days'}</FieldLabel>
            <input
              type="number"
              min={1}
              max={365}
              className="wr-input"
              value={repeatWindowDays}
              onChange={(e) => setRepeatWindowDays(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel>{lang === 'zh' ? '上限额度(元)' : 'Max ¥'}</FieldLabel>
            <input
              type="number"
              min={0}
              className="wr-input"
              value={maxAuthYuan}
              onChange={(e) => setMaxAuthYuan(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel>{lang === 'zh' ? '上门次数上限' : 'Max Visits'}</FieldLabel>
            <input
              type="number"
              min={1}
              className="wr-input"
              value={maxVisits}
              onChange={(e) => setMaxVisits(e.target.value)}
            />
          </div>
        </div>

        <div>
          <FieldLabel>{lang === 'zh' ? '使用条件' : 'Usage Conditions'}</FieldLabel>
          <textarea
            className="wr-textarea"
            rows={2}
            value={usageConditions}
            onChange={(e) => setUsageConditions(e.target.value)}
          />
        </div>

        <div>
          <FieldLabel>
            {lang === 'zh' ? '排除条款（逗号分隔）' : 'Exclusions (comma-separated)'}
          </FieldLabel>
          <input
            className="wr-input"
            value={exclusionsText}
            onChange={(e) => setExclusionsText(e.target.value)}
          />
        </div>

        <div>
          <FieldLabel>{lang === 'zh' ? '版本备注' : 'Notes'}</FieldLabel>
          <input
            className="wr-input"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
      </form>
    </RightDrawer>
  )
}
