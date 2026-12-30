import React, { useEffect, useState } from 'react'
import { api, ApiError } from '@/lib/api'
import { hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { CoveredAssetRecord } from '@/lib/types'
import { AppSelect } from './AppSelect'
import {
  FieldLabel,
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
} from './CommonUI'

export default function NewClaimDrawer({
  open,
  onClose,
  assets,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  assets: CoveredAssetRecord[]
  onCreated: (claimId: string) => void
}) {
  const { t, lang } = useI18n()
  const [serialNo, setSerialNo] = useState('')
  const [faultCode, setFaultCode] = useState('')
  const [faultSymptom, setFaultSymptom] = useState('')
  const [serviceMode, setServiceMode] = useState('onsite_repair')
  const [customerName, setCustomerName] = useState('')
  const [customerContact, setCustomerContact] = useState('')
  const [region, setRegion] = useState('华南区')
  const [purchaseDate, setPurchaseDate] = useState('')
  const [externalSystem, setExternalSystem] = useState('')
  const [externalId, setExternalId] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    setSerialNo('')
    setFaultCode('')
    setFaultSymptom('')
    setServiceMode('onsite_repair')
    setCustomerName('')
    setCustomerContact('')
    setRegion('华南区')
    setPurchaseDate('')
    setExternalSystem('')
    setExternalId('')
  }, [open])

  const matchedAsset = assets.find(
    (a) => a.serialNo.toLowerCase() === serialNo.trim().toLowerCase(),
  )

  const handleSelectKnownAsset = (sn: string) => {
    setSerialNo(sn)
    const found = assets.find((a) => a.serialNo === sn)
    if (found) {
      setCustomerName(found.customerName)
      setRegion(found.region || '华南区')
      setPurchaseDate(found.purchaseDate)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!serialNo.trim() || !faultCode.trim() || !faultSymptom.trim()) {
      await hostToast(
        'warning',
        lang === 'zh'
          ? '请填写序列号、故障代码和故障现象'
          : 'Serial number, fault code, and symptom are required',
      )
      return
    }
    setSubmitting(true)
    try {
      const res = await api.createClaim({
        serialNo: serialNo.trim(),
        faultCode: faultCode.trim().toUpperCase(),
        faultSymptom: faultSymptom.trim(),
        serviceMode,
        customerName: customerName.trim(),
        customerContact: customerContact.trim(),
        region,
        purchaseDate,
        externalSourceSystem: externalSystem.trim(),
        externalSourceId: externalId.trim(),
        externalSourceVersion: externalId.trim() ? 'v1' : '',
      })
      await hostToast(
        'success',
        res.claim.isRepeatFault
          ? lang === 'zh'
            ? `已受理 ${res.claim.claimNo}（检测到 90 天内重复故障，已自动关联 ${res.claim.repeatOfClaimNo} 并升级）`
            : `Claim ${res.claim.claimNo} created (90d repeat fault escalated)`
          : lang === 'zh'
            ? `已受理报修案件 ${res.claim.claimNo}`
            : `Claim ${res.claim.claimNo} created`,
      )
      onCreated(res.claim.id)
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
      title={lang === 'zh' ? '新建保修报修案件' : 'New Warranty Claim'}
      subtitle={
        lang === 'zh'
          ? '受理报修并自动检测 90 天内同故障重复窗口'
          : 'Intake claim with automatic 90-day repeat fault detection'
      }
      footer={
        <>
          <SecondaryButton onClick={onClose} disabled={submitting}>
            {t('cancel')}
          </SecondaryButton>
          <PrimaryButton
            onClick={() => {
              const form = document.getElementById(
                'wr-new-claim-form',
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
      <form id="wr-new-claim-form" onSubmit={handleSubmit} className="space-y-4">
        <div>
          <FieldLabel>
            {lang === 'zh' ? '快速选择在保序列号（可选）' : 'Pick Registered Asset (Optional)'}
          </FieldLabel>
          <AppSelect
            value={matchedAsset ? matchedAsset.serialNo : ''}
            onValueChange={handleSelectKnownAsset}
            placeholder={
              lang === 'zh' ? '从台账选择或下方手动输入序列号' : 'Select or type serial below'
            }
            options={assets.slice(0, 30).map((a) => ({
              value: a.serialNo,
              label: `${a.serialNo} · ${a.productName} (${a.customerName || a.region})`,
            }))}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel required>
              {lang === 'zh' ? '产品序列号' : 'Serial Number'}
            </FieldLabel>
            <input
              className="wr-input"
              value={serialNo}
              onChange={(e) => setSerialNo(e.target.value)}
              placeholder="SN-GREE-8821"
            />
          </div>
          <div>
            <FieldLabel required>
              {lang === 'zh' ? '故障代码' : 'Fault Code'}
            </FieldLabel>
            <input
              className="wr-input"
              value={faultCode}
              onChange={(e) => setFaultCode(e.target.value)}
              placeholder="E6 / P4 / S2"
            />
          </div>
        </div>

        {matchedAsset ? (
          <div className="rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs text-[var(--text-2)]">
            <div className="font-medium text-[var(--text)]">
              {matchedAsset.productName} · {matchedAsset.productModel}
            </div>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
              <span>{lang === 'zh' ? '批次' : 'Batch'}: {matchedAsset.batchNo || '-'}</span>
              <span>{lang === 'zh' ? '购机' : 'Purchased'}: {matchedAsset.purchaseDate || '-'}</span>
              <span>{lang === 'zh' ? '保修至' : 'Expires'}: {matchedAsset.warrantyExpiresAt || '-'}</span>
            </div>
          </div>
        ) : null}

        <div>
          <FieldLabel required>
            {lang === 'zh' ? '故障现象描述' : 'Fault Symptom'}
          </FieldLabel>
          <textarea
            className="wr-textarea"
            rows={3}
            value={faultSymptom}
            onChange={(e) => setFaultSymptom(e.target.value)}
            placeholder={
              lang === 'zh'
                ? '描述报错代码、复现条件与远程排查记录'
                : 'Describe symptoms, error codes, and remote triage notes'
            }
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel>{lang === 'zh' ? '预期服务方式' : 'Service Mode'}</FieldLabel>
            <AppSelect
              value={serviceMode}
              onValueChange={setServiceMode}
              options={[
                { value: 'remote_guide', label: t('mode_remote_guide') },
                { value: 'onsite_repair', label: t('mode_onsite_repair') },
                { value: 'mail_in', label: t('mode_mail_in') },
                { value: 'replacement', label: t('mode_replacement') },
                { value: 'goodwill', label: t('mode_goodwill') },
              ]}
            />
          </div>
          <div>
            <FieldLabel>{lang === 'zh' ? '所属区域' : 'Region'}</FieldLabel>
            <AppSelect
              value={region}
              onValueChange={setRegion}
              options={[
                { value: '华南区', label: '华南区' },
                { value: '华东区', label: '华东区' },
                { value: '华北区', label: '华北区' },
                { value: '西南区', label: '西南区' },
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel>{lang === 'zh' ? '客户姓名' : 'Customer Name'}</FieldLabel>
            <input
              className="wr-input"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder={lang === 'zh' ? '陈女士' : 'Customer name'}
            />
          </div>
          <div>
            <FieldLabel>{lang === 'zh' ? '客户联系方式' : 'Contact Phone'}</FieldLabel>
            <input
              className="wr-input"
              value={customerContact}
              onChange={(e) => setCustomerContact(e.target.value)}
              placeholder="13800138000"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <FieldLabel>{lang === 'zh' ? '购机日期' : 'Purchase Date'}</FieldLabel>
            <input
              type="date"
              className="wr-input"
              value={purchaseDate}
              onChange={(e) => setPurchaseDate(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel>
              {lang === 'zh' ? '外部来源引用（退换货/现场派工）' : 'External Ref (Returns / Field)'}
            </FieldLabel>
            <div className="grid grid-cols-2 gap-2">
              <AppSelect
                value={externalSystem}
                onValueChange={setExternalSystem}
                placeholder={lang === 'zh' ? '来源' : 'Source'}
                options={[
                  { value: '', label: lang === 'zh' ? '无外部引用' : 'None' },
                  { value: 'returns', label: 'returns' },
                  { value: 'fieldservice', label: 'fieldservice' },
                  { value: 'oms', label: 'oms' },
                ]}
              />
              <input
                className="wr-input"
                value={externalId}
                onChange={(e) => setExternalId(e.target.value)}
                placeholder="FS-2026..."
              />
            </div>
          </div>
        </div>
      </form>
    </RightDrawer>
  )
}
