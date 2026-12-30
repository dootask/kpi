import React, { useState } from 'react'
import { api, ApiError } from '@/lib/api'
import { hostSelectUsers, hostToast, isHostEnvironment } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { AppSelect } from './AppSelect'
import {
  FieldLabel,
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
} from './CommonUI'

export default function RoleDrawer({
  open,
  onClose,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const { t, lang } = useI18n()
  const [userid, setUserid] = useState('')
  const [role, setRole] = useState('technician')
  const [regionScope, setRegionScope] = useState('')
  const [canExport, setCanExport] = useState(false)
  const [canViewSensitive, setCanViewSensitive] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const handlePickUser = async () => {
    const picked = await hostSelectUsers({ max: 1 })
    if (picked && picked.length > 0) {
      setUserid(String(picked[0]))
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const uid = Number(userid)
    if (!uid || uid <= 0) {
      await hostToast(
        'warning',
        lang === 'zh' ? '请选择或输入有效用户 ID' : 'Valid user ID required',
      )
      return
    }
    setSubmitting(true)
    try {
      await api.grantRole({
        userid: uid,
        role,
        regionScope,
        canExport,
        canViewSensitive,
      })
      await hostToast(
        'success',
        lang === 'zh' ? '角色与分级授权已生效' : 'Role authorization granted',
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
      title={lang === 'zh' ? '新增角色与分级授权' : 'Grant Role & Scoped Access'}
      subtitle={
        lang === 'zh'
          ? '按区域隔离附件与案件访问；导出与敏感联系方式须单独授予'
          : 'Scope regional access; export and sensitive PII require explicit grants'
      }
      widthClass="md:w-[460px]"
      footer={
        <>
          <SecondaryButton onClick={onClose} disabled={submitting}>
            {t('cancel')}
          </SecondaryButton>
          <PrimaryButton
            onClick={() => {
              const form = document.getElementById(
                'wr-role-form',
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
      <form id="wr-role-form" onSubmit={handleSubmit} className="space-y-4">
        <div>
          <FieldLabel required>
            {lang === 'zh' ? '成员' : 'Member'}
          </FieldLabel>
          <div className="flex items-center gap-2">
            <input
              type="number"
              className="wr-input flex-1"
              value={userid}
              onChange={(e) => setUserid(e.target.value)}
              placeholder={lang === 'zh' ? '成员 ID' : 'User ID'}
            />
            {isHostEnvironment() ? (
              <SecondaryButton onClick={handlePickUser}>
                {lang === 'zh' ? '选人' : 'Pick'}
              </SecondaryButton>
            ) : null}
          </div>
        </div>

        <div>
          <FieldLabel>{lang === 'zh' ? '角色' : 'Role'}</FieldLabel>
          <AppSelect
            value={role}
            onValueChange={setRole}
            options={[
              { value: 'admin', label: lang === 'zh' ? '系统管理员' : 'Admin' },
              { value: 'service_manager', label: lang === 'zh' ? '保修服务主管' : 'Service Manager' },
              { value: 'technician', label: lang === 'zh' ? '专员 / 工程师' : 'Technician' },
              { value: 'auditor', label: lang === 'zh' ? '只读审计员' : 'Auditor' },
            ]}
          />
        </div>

        <div>
          <FieldLabel>
            {lang === 'zh' ? '区域访问范围（留空为全区域）' : 'Region Scope (empty = all)'}
          </FieldLabel>
          <AppSelect
            value={regionScope}
            onValueChange={setRegionScope}
            options={[
              { value: '', label: lang === 'zh' ? '全部区域' : 'All Regions' },
              { value: '华南区', label: '华南区' },
              { value: '华东区', label: '华东区' },
              { value: '华北区', label: '华北区' },
            ]}
          />
        </div>

        <div className="space-y-2.5 pt-1">
          <label className="flex cursor-pointer items-start gap-2.5 text-sm text-[var(--text)]">
            <span className="flex h-5 items-center">
              <input
                type="checkbox"
                checked={canExport}
                onChange={(e) => setCanExport(e.target.checked)}
                className="h-4 w-4 accent-[var(--brand)]"
              />
            </span>
            <span>
              {lang === 'zh'
                ? '单独授予 CSV 导出权限'
                : 'Explicitly grant CSV export permission'}
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-2.5 text-sm text-[var(--text)]">
            <span className="flex h-5 items-center">
              <input
                type="checkbox"
                checked={canViewSensitive}
                onChange={(e) => setCanViewSensitive(e.target.checked)}
                className="h-4 w-4 accent-[var(--brand)]"
              />
            </span>
            <span>
              {lang === 'zh'
                ? '单独授予客户完整联系方式查看权限'
                : 'Explicitly grant unmasked customer contact view'}
            </span>
          </label>
        </div>
      </form>
    </RightDrawer>
  )
}
