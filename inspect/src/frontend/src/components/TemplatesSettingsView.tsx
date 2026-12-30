import { useState } from 'react'
import {
  Bell,
  Camera,
  Edit2,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Trash2,
  Users,
} from 'lucide-react'
import {
  deleteTemplateApi,
  sendTestAlertApi,
  triggerOverdueScanApi,
  updateAlertSettingsApi,
} from '@/lib/api'
import { confirmAction, pickDooTaskGroups, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { AlertSettings, ChecklistTemplate } from '@/lib/types'

export function TemplatesSettingsView({
  templates,
  alertSettings,
  isAdmin,
  onCreateTemplate,
  onEditTemplate,
  onTemplatesChanged,
  onSettingsChanged,
}: {
  templates: Array<ChecklistTemplate>
  alertSettings: AlertSettings
  isAdmin: boolean
  onCreateTemplate: () => void
  onEditTemplate: (tpl: ChecklistTemplate) => void
  onTemplatesChanged: () => void
  onSettingsChanged: (next: AlertSettings) => void
}) {
  const { t } = useLocale()
  const [savingSettings, setSavingSettings] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [testing, setTesting] = useState(false)

  async function patchSettings(patch: Partial<AlertSettings>) {
    if (!isAdmin) {
      await showToast('warning', '仅巡检管理员可修改告警设置')
      return
    }
    setSavingSettings(true)
    try {
      const res = await updateAlertSettingsApi(patch)
      onSettingsChanged(res.alertSettings)
      await showToast('success', '告警设置已保存')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSavingSettings(false)
    }
  }

  async function handlePickDefaultGroup() {
    const res = await pickDooTaskGroups({
      selected:
        alertSettings.defaultAlertDialogId > 0
          ? [alertSettings.defaultAlertDialogId]
          : [],
      existing:
        alertSettings.defaultAlertDialogId > 0
          ? [
              {
                dialogId: alertSettings.defaultAlertDialogId,
                name: alertSettings.defaultAlertDialogName,
              },
            ]
          : [],
    })
    if (res.status === 'picked' && res.groups.length > 0) {
      await patchSettings({
        defaultAlertDialogId: res.groups[0].dialogId,
        defaultAlertDialogName: res.groups[0].name,
      })
    } else if (res.status === 'unsupported') {
      await showToast('info', '请在工作台应用内选择告警群')
    }
  }

  async function handleScanOverdue() {
    setScanning(true)
    try {
      const res = await triggerOverdueScanApi()
      await showToast(
        'success',
        `扫描 ${res.result.scannedPoints} 个点位，发现 ${res.result.overduePoints} 个漏检，已推送 ${res.result.alertsSent} 条提醒`,
      )
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setScanning(false)
    }
  }

  async function handleTestAlert() {
    setTesting(true)
    try {
      const res = await sendTestAlertApi()
      await showToast(res.sent ? 'success' : 'warning', res.message)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setTesting(false)
    }
  }

  async function handleDeleteTemplate(tpl: ChecklistTemplate) {
    const ok = await confirmAction({
      title: `删除模板「${tpl.name}」？`,
      content: '仅未被任何巡检点位绑定的模板允许删除。',
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteTemplateApi(tpl.id)
      await showToast('success', '模板已删除')
      onTemplatesChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  return (
    <div className="space-y-5">
      {/* 检查表模板管理 */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text)]">
              {t('templatesTitle')}（{templates.length}）
            </h2>
            <p className="text-xs text-[var(--text-3)]">
              支持正常/异常单选、数值区间自动判异、勾选确认与文本备注 4 类题型
            </p>
          </div>
          <button
            type="button"
            onClick={onCreateTemplate}
            className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1 rounded-full bg-[var(--brand)] px-3.5 text-xs font-medium text-white ins-hover-primary"
          >
            <Plus className="h-3.5 w-3.5" />
            {t('newTemplate')}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {templates.map((tpl) => (
            <div
              key={tpl.id}
              className="flex flex-col justify-between gap-3 rounded-2xl bg-[var(--block)] p-4"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold text-[var(--text)]">
                      {tpl.name}
                    </h3>
                    <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                      {tpl.category || '通用'} · {tpl.items.length} 条检查项
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onEditTemplate(tpl)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] ins-hover-fill"
                      title={t('edit')}
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteTemplate(tpl)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                        title={t('delete')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {tpl.description && (
                  <p className="line-clamp-2 text-xs text-[var(--text-2)]">
                    {tpl.description}
                  </p>
                )}

                <div className="flex flex-wrap gap-1.5">
                  {tpl.requirePhotoOnAbnormal && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                      <ShieldAlert className="h-3 w-3" />
                      异常必拍
                    </span>
                  )}
                  {tpl.forceCamera && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[var(--info-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--info-text)]">
                      <Camera className="h-3 w-3" />
                      强制相机
                    </span>
                  )}
                </div>

                <div className="space-y-1 pt-1">
                  {tpl.items.slice(0, 4).map((it) => (
                    <div
                      key={it.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-[var(--fill-subtle)] px-2.5 py-1 text-[11px]"
                    >
                      <span className="truncate text-[var(--text)]">
                        {it.label}
                      </span>
                      <span className="shrink-0 text-[var(--text-3)]">
                        {it.itemType === 'number' &&
                        (it.minValue !== null || it.maxValue !== null)
                          ? `${it.minValue ?? ''}–${it.maxValue ?? ''}${it.unit}`
                          : t(`itemType_${it.itemType}`)}
                      </span>
                    </div>
                  ))}
                  {tpl.items.length > 4 && (
                    <div className="text-[11px] text-[var(--text-3)]">
                      +{tpl.items.length - 4} 项...
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 告警与漏检预警设置 */}
      <section className="space-y-4 rounded-2xl bg-[var(--block)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-[var(--primary-text)]" />
            <h2 className="text-sm font-semibold text-[var(--text)]">
              {t('settingsAlertTitle')}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={testing}
              onClick={() => void handleTestAlert()}
              className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] ins-hover-fill disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {t('sendTestAlert')}
            </button>
            {isAdmin && (
              <button
                type="button"
                disabled={scanning}
                onClick={() => void handleScanOverdue()}
                className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)] disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`}
                />
                {t('scanOverdueNow')}
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-2 rounded-xl bg-[var(--fill-subtle)] p-3.5">
            <div className="text-xs font-medium text-[var(--text)]">
              {t('defaultAlertGroup')}
            </div>
            <div className="flex items-center gap-2">
              <div className="flex h-10 md:h-8 min-w-0 flex-1 items-center rounded-lg bg-[var(--block)] px-3 text-xs text-[var(--text)]">
                <span className="truncate">
                  {alertSettings.defaultAlertDialogId > 0
                    ? `${alertSettings.defaultAlertDialogName || '告警群'} (#${alertSettings.defaultAlertDialogId})`
                    : '未绑定默认告警群'}
                </span>
              </div>
              {isAdmin && (
                <>
                  <button
                    type="button"
                    disabled={savingSettings}
                    onClick={() => void handlePickDefaultGroup()}
                    className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white ins-hover-primary disabled:opacity-50"
                  >
                    <Users className="h-3.5 w-3.5" />
                    {t('pickGroup')}
                  </button>
                  {alertSettings.defaultAlertDialogId > 0 && (
                    <button
                      type="button"
                      disabled={savingSettings}
                      onClick={() =>
                        void patchSettings({
                          defaultAlertDialogId: 0,
                          defaultAlertDialogName: '',
                        })
                      }
                      className="inline-flex h-10 md:h-8 shrink-0 items-center rounded-lg bg-[var(--fill-button)] px-2.5 text-xs text-[var(--text-2)] ins-hover-fill"
                    >
                      {t('clearGroup')}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="space-y-2.5 rounded-xl bg-[var(--fill-subtle)] p-3.5">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-[var(--text)]">
                异常打卡自动推送责任人与告警群
              </span>
              <button
                type="button"
                role="switch"
                disabled={!isAdmin || savingSettings}
                aria-checked={alertSettings.abnormalAlertEnabled}
                onClick={() =>
                  void patchSettings({
                    abnormalAlertEnabled: !alertSettings.abnormalAlertEnabled,
                  })
                }
                className="ins-switch"
              />
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-[var(--text)]">
                后台定时扫描超期漏检点位并群告警
              </span>
              <button
                type="button"
                role="switch"
                disabled={!isAdmin || savingSettings}
                aria-checked={alertSettings.missedAlertEnabled}
                onClick={() =>
                  void patchSettings({
                    missedAlertEnabled: !alertSettings.missedAlertEnabled,
                  })
                }
                className="ins-switch"
              />
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
