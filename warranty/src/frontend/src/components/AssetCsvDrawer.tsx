import React, { useEffect, useState } from 'react'
import { api, ApiError } from '@/lib/api'
import { hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { PolicyRecord } from '@/lib/types'
import { AppSelect } from './AppSelect'
import {
  FieldLabel,
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
  StatusPill,
} from './CommonUI'

const SAMPLE_CSV = `serialNo,productName,productModel,batchNo,supplier,region,channel,customerName,customerContact,purchaseDate,salesProofRef,policyId
SN-GREE-9012,变频挂式空调 1.5P,KFR-35GW/NhGc1B,BATCH-2605-A,格林制冷华南厂,华南区,线上旗舰店,黄志明,13800139012,2026-05-01,INV-20260501-9012,pol_hvac_24m_v1
SN-AIR-3405,医用级空气净化器,AP-600Pro,BATCH-2605-P,清风传感科技厂,华东区,线上旗舰店,陆子涵,18621093405,2026-05-03,INV-20260503-3405,pol_air_12m_v1`

export default function AssetCsvDrawer({
  open,
  onClose,
  policies,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  policies: PolicyRecord[]
  onSaved: () => void
}) {
  const { t, lang } = useI18n()
  const [mode, setMode] = useState<'single' | 'csv'>('single')
  const [serialNo, setSerialNo] = useState('')
  const [productName, setProductName] = useState('')
  const [productModel, setProductModel] = useState('')
  const [batchNo, setBatchNo] = useState('')
  const [supplier, setSupplier] = useState('')
  const [region, setRegion] = useState('华南区')
  const [channel, setChannel] = useState('线上旗舰店')
  const [customerName, setCustomerName] = useState('')
  const [customerContact, setCustomerContact] = useState('')
  const [purchaseDate, setPurchaseDate] = useState('2026-05-01')
  const [salesProofRef, setSalesProofRef] = useState('')
  const [policyId, setPolicyId] = useState('')
  const [csvText, setCsvText] = useState(SAMPLE_CSV)
  const [preview, setPreview] = useState<{
    validCount: number
    errorCount: number
    errorRows: Array<{ row: number; serialNo: string; error: string }>
  } | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    setPreview(null)
    if (policies.length > 0 && !policyId) {
      setPolicyId(policies[0].id)
    }
  }, [open, policies, policyId])

  const handleSingleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!serialNo.trim() || !productName.trim()) {
      await hostToast(
        'warning',
        lang === 'zh' ? '请填写序列号与产品名称' : 'Serial and product name required',
      )
      return
    }
    setSubmitting(true)
    try {
      await api.createAsset({
        serialNo: serialNo.trim(),
        productName: productName.trim(),
        productModel: productModel.trim(),
        batchNo: batchNo.trim(),
        supplier: supplier.trim(),
        region,
        channel,
        customerName: customerName.trim(),
        customerContact: customerContact.trim(),
        purchaseDate,
        salesProofRef: salesProofRef.trim(),
        policyId,
      })
      await hostToast(
        'success',
        lang === 'zh' ? `已登记序列号 ${serialNo.trim()}` : 'Asset registered',
      )
      onSaved()
      onClose()
    } catch (err) {
      await hostToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  const handlePreviewCsv = async () => {
    setSubmitting(true)
    try {
      const res = await api.previewAssetsCsv(csvText)
      setPreview(res)
    } catch (err) {
      await hostToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  const handleCommitCsv = async () => {
    setSubmitting(true)
    try {
      const res = await api.commitAssetsCsv(csvText)
      await hostToast(
        'success',
        lang === 'zh'
          ? `已导入 ${res.importedCount} 条资产（跳过错误 ${res.errorCount} 条）`
          : `Imported ${res.importedCount} assets (${res.errorCount} errors skipped)`,
      )
      onSaved()
      onClose()
    } catch (err) {
      await hostToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={lang === 'zh' ? '登记在保资产 / CSV 批量导入' : 'Register Asset / CSV Import'}
      subtitle={
        lang === 'zh'
          ? '录入序列号、批次号与销售凭证，支持 CSV 预检错误行'
          : 'Register serial & batch records or preview CSV import'
      }
      footer={
        <>
          <SecondaryButton onClick={onClose} disabled={submitting}>
            {t('cancel')}
          </SecondaryButton>
          {mode === 'single' ? (
            <PrimaryButton
              onClick={() => {
                const form = document.getElementById(
                  'wr-asset-form',
                ) as HTMLFormElement | null
                form?.requestSubmit()
              }}
              disabled={submitting}
            >
              {submitting ? t('saving') : t('submit')}
            </PrimaryButton>
          ) : (
            <>
              <SecondaryButton onClick={handlePreviewCsv} disabled={submitting}>
                {lang === 'zh' ? '校验预览' : 'Preview'}
              </SecondaryButton>
              <PrimaryButton
                onClick={handleCommitCsv}
                disabled={submitting || !preview || preview.validCount === 0}
              >
                {lang === 'zh'
                  ? `确认导入 (${preview?.validCount ?? 0})`
                  : `Import (${preview?.validCount ?? 0})`}
              </PrimaryButton>
            </>
          )}
        </>
      }
    >
      <div className="mb-4 inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
        <button
          type="button"
          onClick={() => setMode('single')}
          className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
            mode === 'single'
              ? 'bg-[var(--segment)] text-[var(--text)]'
              : 'text-[var(--text-2)] hover:text-[var(--text)]'
          }`}
          style={mode === 'single' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
        >
          {lang === 'zh' ? '单台登记' : 'Single Asset'}
        </button>
        <button
          type="button"
          onClick={() => setMode('csv')}
          className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
            mode === 'csv'
              ? 'bg-[var(--segment)] text-[var(--text)]'
              : 'text-[var(--text-2)] hover:text-[var(--text)]'
          }`}
          style={mode === 'csv' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
        >
          {lang === 'zh' ? 'CSV 预检导入' : 'CSV Preview Import'}
        </button>
      </div>

      {mode === 'single' ? (
        <form id="wr-asset-form" onSubmit={handleSingleSubmit} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel required>{lang === 'zh' ? '序列号' : 'Serial No'}</FieldLabel>
              <input
                className="wr-input"
                value={serialNo}
                onChange={(e) => setSerialNo(e.target.value)}
                placeholder="SN-GREE-9001"
              />
            </div>
            <div>
              <FieldLabel>{lang === 'zh' ? '生产批次' : 'Batch No'}</FieldLabel>
              <input
                className="wr-input"
                value={batchNo}
                onChange={(e) => setBatchNo(e.target.value)}
                placeholder="BATCH-2605-A"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel required>{lang === 'zh' ? '产品名称' : 'Product Name'}</FieldLabel>
              <input
                className="wr-input"
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                placeholder="变频挂式空调 1.5P"
              />
            </div>
            <div>
              <FieldLabel>{lang === 'zh' ? '产品型号' : 'Model'}</FieldLabel>
              <input
                className="wr-input"
                value={productModel}
                onChange={(e) => setProductModel(e.target.value)}
                placeholder="KFR-35GW/NhGc1B"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel>{lang === 'zh' ? '供应商/工厂' : 'Supplier'}</FieldLabel>
              <input
                className="wr-input"
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
                placeholder="格林制冷华南厂"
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
                ]}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel>{lang === 'zh' ? '客户姓名' : 'Customer'}</FieldLabel>
              <input
                className="wr-input"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel>{lang === 'zh' ? '客户电话' : 'Phone'}</FieldLabel>
              <input
                className="wr-input"
                value={customerContact}
                onChange={(e) => setCustomerContact(e.target.value)}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <FieldLabel>{lang === 'zh' ? '购买日期' : 'Purchase Date'}</FieldLabel>
              <input
                type="date"
                className="wr-input"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel>{lang === 'zh' ? '销售凭证号' : 'Sales Proof Ref'}</FieldLabel>
              <input
                className="wr-input"
                value={salesProofRef}
                onChange={(e) => setSalesProofRef(e.target.value)}
                placeholder="INV-20260501-001"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel>{lang === 'zh' ? '销售渠道' : 'Channel'}</FieldLabel>
              <AppSelect
                value={channel}
                onValueChange={setChannel}
                options={[
                  { value: '线上旗舰店', label: '线上旗舰店' },
                  { value: '线下直营店', label: '线下直营店' },
                  { value: '工程渠道', label: '工程渠道' },
                  { value: '经销商', label: '经销商' },
                ]}
              />
            </div>
            <div>
              <FieldLabel>{lang === 'zh' ? '适用保修政策' : 'Policy'}</FieldLabel>
              <AppSelect
                value={policyId}
                onValueChange={setPolicyId}
                placeholder={lang === 'zh' ? '选择政策' : 'Select policy'}
                options={policies.map((p) => ({
                  value: p.id,
                  label: `${p.code} v${p.version} (${p.durationMonths}m)`,
                }))}
              />
            </div>
          </div>
        </form>
      ) : (
        <div className="space-y-3.5">
          <div>
            <FieldLabel>
              {lang === 'zh'
                ? 'CSV 内容（首行为表头，点击「校验预览」检查行级错误）'
                : 'CSV Content (header row first; click Preview to validate)'}
            </FieldLabel>
            <textarea
              className="wr-textarea font-mono text-xs"
              rows={7}
              value={csvText}
              onChange={(e) => {
                setCsvText(e.target.value)
                setPreview(null)
              }}
            />
          </div>
          {preview ? (
            <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3.5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <StatusPill
                  tone="success"
                  label={`${lang === 'zh' ? '可导入' : 'Valid'}: ${preview.validCount}`}
                />
                <StatusPill
                  tone={preview.errorCount > 0 ? 'danger' : 'neutral'}
                  label={`${lang === 'zh' ? '错误行' : 'Errors'}: ${preview.errorCount}`}
                />
              </div>
              {preview.errorRows.length > 0 ? (
                <div className="space-y-1.5 pt-1 text-xs">
                  {preview.errorRows.map((er, i) => (
                    <div
                      key={`${er.row}-${i}`}
                      className="rounded-lg bg-[var(--danger-soft)] px-2.5 py-1.5 text-[var(--danger-text)]"
                    >
                      #{er.row} ({er.serialNo || '-'}): {er.error}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </RightDrawer>
  )
}
