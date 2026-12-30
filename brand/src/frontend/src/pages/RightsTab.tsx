import { useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Plus,
  ShieldAlert,
  ShieldOff,
  Type,
} from 'lucide-react'
import { StatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { BrandAsset, License, LicenseAlert } from '@/lib/types'

export function RightsTab({
  licenses,
  alerts,
  fontAssets,
  onOpenNewLicense,
  onOpenAsset,
  onRefresh,
}: {
  licenses: License[]
  alerts: LicenseAlert[]
  fontAssets: BrandAsset[]
  onOpenNewLicense: () => void
  onOpenAsset: (id: string) => void
  onRefresh: () => void
}) {
  const { t } = useI18n()
  const [busyId, setBusyId] = useState('')

  const handleVerify = async (lic: License) => {
    const ok = await confirmAction({
      title: `独立版权复核通过 ${lic.code}？`,
      content: `请确认已核对「${lic.title}」（权利方：${lic.holder}，有效期至 ${lic.valid_to}）的许可证原件。创建人不可自批。`,
    })
    if (!ok) return
    setBusyId(lic.id)
    try {
      await api.verifyLicense(lic.id, '法务版权独立复核通过')
      await showToast('success', `许可 ${lic.code} 已复核生效`)
      onRefresh()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusyId('')
    }
  }

  const handleRevoke = async (lic: License) => {
    const ok = await confirmAction({
      title: `确认撤销许可 ${lic.code}？`,
      content: `撤销后，所有仅依赖该许可的素材与外链将立即阻断后续下载；已离线下载的副本无法远程收回。`,
      okType: 'danger',
    })
    if (!ok) return
    setBusyId(lic.id)
    try {
      const res = await api.revokeLicense(lic.id, '版权到期或合约终止撤销')
      await showToast(
        'warning',
        `已撤销许可，影响 ${res.affected_assets.length} 个素材版本`,
      )
      onRefresh()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusyId('')
    }
  }

  return (
    <div className="space-y-4">
      {/* Risk & Expiry Alerts */}
      {alerts.length > 0 && (
        <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
              <AlertTriangle className="h-4 w-4 text-[var(--warning-text)]" />
              <span>版权临期、未知授权与风险引用告警</span>
              <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--warning-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
                <span>{alerts.length}</span>
              </span>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {alerts.map((al) => (
              <div
                key={al.id}
                className="rounded-xl bg-[var(--block-2)] p-3 space-y-1 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--text)]">
                    {al.title}
                  </span>
                  <StatusBadge status={al.severity} />
                </div>
                <p className="text-[var(--text-2)] leading-relaxed">{al.detail}</p>
                {al.recommended_hint && (
                  <p className="text-[11px] text-[var(--text-3)]">
                    建议：{al.recommended_hint}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Font Seat Governance Highlight */}
      <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
            <Type className="h-4 w-4 text-[var(--primary-text)]" />
            <span>字体使用策略与内部具名席位管控</span>
          </div>
          <span className="rounded-full bg-[var(--danger-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--danger-text)]">
            禁止匿名外发字体原件 · 字体包不注入公开页面
          </span>
        </div>
        {fontAssets.length === 0 ? (
          <p className="text-xs text-[var(--text-3)]">暂无字体素材</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {fontAssets.map((fa) => (
              <div
                key={fa.id}
                onClick={() => onOpenAsset(fa.id)}
                className="cursor-pointer rounded-xl bg-[var(--block-2)] p-3.5 space-y-2 dam-card-hover"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-mono text-[var(--text-3)]">
                      {fa.code}
                    </div>
                    <div className="text-sm font-semibold text-[var(--text)] truncate">
                      {fa.title}
                    </div>
                  </div>
                  <StatusBadge status={fa.license_status} />
                </div>
                <p className="text-xs text-[var(--text-2)]">{fa.license_summary}</p>
                <div className="text-[11px] text-[var(--primary-text)]">
                  点击查看已分配具名席位名单与下载核验 →
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* License Registry */}
      <div className="rounded-2xl bg-[var(--block)] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 border-b border-[var(--separator)]">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text)]">
              版权与字体许可证台账
            </h3>
            <p className="text-xs text-[var(--text-3)]">
              多许可关联时仅匹配满足目标用途的单一完整授权路径，绝不拼凑跨许可权利
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenNewLicense}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white dam-hover-primary"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('newLicense')}</span>
          </button>
        </div>

        <div className="hidden md:block min-w-0 overflow-x-auto">
          <table className="w-full text-left text-[13px] border-collapse">
            <thead>
              <tr className="border-b border-[var(--separator)] text-xs text-[var(--text-3)]">
                <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">编码 / 许可名称</th>
                <th className="py-3 px-3 font-medium whitespace-nowrap">权利方与期限</th>
                <th className="py-3 px-3 font-medium whitespace-nowrap">地域 / 媒介</th>
                <th className="py-3 px-3 font-medium whitespace-nowrap">关键权限与席位</th>
                <th className="py-3 px-3 font-medium whitespace-nowrap">状态</th>
                <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--separator)]">
              {licenses.map((lic) => (
                <tr key={lic.id} className="dam-hover-block">
                  <td className="py-3 pl-4 pr-3">
                    <div className="font-medium text-[var(--text)]">{lic.title}</div>
                    <div className="text-[11px] font-mono text-[var(--text-3)]">
                      {lic.code} · 关联 {lic.linked_asset_count} 个素材版
                    </div>
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap text-xs">
                    <div className="text-[var(--text)]">{lic.holder}</div>
                    <div className="text-[11px] text-[var(--text-3)] tabular-nums">
                      {lic.valid_from} ~ {lic.valid_to}
                    </div>
                  </td>
                  <td className="py-3 px-3 text-xs text-[var(--text-2)]">
                    <div>{lic.territory.join(', ')}</div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {lic.media.join(', ')}
                    </div>
                  </td>
                  <td className="py-3 px-3 text-xs">
                    <div className="flex flex-wrap gap-1">
                      <StatusBadge
                        status={lic.redistribution_allowed ? 'verified' : 'revoked'}
                        label={lic.redistribution_allowed ? '可外发' : '禁外发'}
                      />
                      {lic.seat_limit > 0 && (
                        <span className="rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--info-text)] tabular-nums">
                          席位 {lic.seats_used || 0}/{lic.seat_limit}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <StatusBadge status={lic.status} />
                  </td>
                  <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      {lic.status === 'unverified' && (
                        <button
                          type="button"
                          disabled={busyId === lic.id}
                          onClick={() => handleVerify(lic)}
                          className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>{t('verify')}</span>
                        </button>
                      )}
                      {(lic.status === 'verified' || lic.status === 'unverified') && (
                        <button
                          type="button"
                          disabled={busyId === lic.id}
                          onClick={() => handleRevoke(lic)}
                          className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                        >
                          <ShieldOff className="h-3.5 w-3.5" />
                          <span>{t('revoke')}</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="divide-y divide-[var(--separator)] md:hidden">
          {licenses.map((lic) => (
            <div key={lic.id} className="p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] font-mono text-[var(--text-3)]">
                    {lic.code}
                  </div>
                  <div className="text-sm font-semibold text-[var(--text)]">
                    {lic.title}
                  </div>
                </div>
                <StatusBadge status={lic.status} />
              </div>
              <div className="text-xs text-[var(--text-2)]">
                {lic.holder} · {lic.valid_from} ~ {lic.valid_to}
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <StatusBadge
                  status={lic.redistribution_allowed ? 'verified' : 'revoked'}
                  label={lic.redistribution_allowed ? '可外发' : '禁外发'}
                />
                {lic.seat_limit > 0 && (
                  <span className="text-xs text-[var(--info-text)] tabular-nums">
                    席位 {lic.seats_used || 0}/{lic.seat_limit}
                  </span>
                )}
                {lic.status === 'unverified' && (
                  <button
                    type="button"
                    onClick={() => handleVerify(lic)}
                    className="ml-auto h-7 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                  >
                    复核通过
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-start gap-2 rounded-xl bg-[var(--block)] p-3.5 text-xs text-[var(--text-2)]">
        <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--warning-text)] mt-0.5" />
        <span>
          授权标注仅用于内部流转与外发技术闸门控制，不构成法律意见；未知授权或未通过独立复核的素材默认禁止通过外链分发。
        </span>
      </div>
    </div>
  )
}
