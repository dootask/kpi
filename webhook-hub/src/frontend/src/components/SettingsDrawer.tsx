import { useEffect, useState } from 'react'
import { Bot, Loader2, Users, X } from 'lucide-react'
import { AppDrawer } from '#/components/ui/AppDrawer'
import { UserChip } from '#/components/UserChip'
import { apiRequest } from '#/lib/api-client'
import {
  fetchDooTaskUsersSafe,
  pickDooTaskUsers,
  showToast,
} from '#/lib/dootask'
import { useI18n } from '#/lib/i18n'
import type { AlertSettings, UserLite } from '#/lib/types'

export function SettingsDrawer({
  open,
  onClose,
  settings,
  userMap,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  settings: AlertSettings | null
  userMap: Record<number, UserLite>
  onSaved: (next: AlertSettings) => void
}) {
  const { t, locale } = useI18n()
  const [enabled, setEnabled] = useState(true)
  const [debounceMinutes, setDebounceMinutes] = useState(5)
  const [adminIds, setAdminIds] = useState<Array<number>>([])
  const [localUsers, setLocalUsers] = useState<Record<number, UserLite>>({})
  const [saving, setSaving] = useState(false)
  const [initingBot, setInitingBot] = useState(false)

  useEffect(() => {
    if (!open || !settings) return
    setEnabled(settings.failureAlertEnabled)
    setDebounceMinutes(settings.debounceMinutes)
    setAdminIds(settings.alertAdminUserIds)
  }, [open, settings])

  useEffect(() => {
    if (!open || adminIds.length === 0) return
    const missing = adminIds.filter((uid) => {
      const existing = localUsers[uid] || userMap[uid]
      return !existing || !existing.avatar
    })
    if (missing.length === 0) return

    let cancelled = false
    void Promise.all([
      fetchDooTaskUsersSafe(missing),
      apiRequest<{ users: Record<number, UserLite> }>('/users/resolve', {
        method: 'POST',
        json: { userIds: missing },
      })
        .then((r) => r.users ?? {})
        .catch(() => ({}) as Record<number, UserLite>),
    ]).then(([hostUsers, apiUsers]) => {
      if (cancelled) return
      const merged: Record<number, UserLite> = {}
      for (const uid of missing) {
        const apiU = apiUsers[uid]
        const hostU = hostUsers[uid]
        if (apiU || hostU) {
          merged[uid] = {
            userid: uid,
            nickname: hostU?.nickname || apiU?.nickname || `用户#${uid}`,
            email: hostU?.email || apiU?.email,
            avatar: hostU?.avatar || apiU?.avatar,
          }
        }
      }
      if (Object.keys(merged).length > 0) {
        setLocalUsers((prev) => ({ ...prev, ...merged }))
      }
    })
    return () => {
      cancelled = true
    }
  }, [open, adminIds, userMap])

  async function handlePickUsers() {
    const res = await pickDooTaskUsers({
      selected: adminIds,
      max: 10,
      title: t('selectUsers'),
    })
    if (res.status === 'cancelled') return
    if (res.status === 'unsupported') {
      await showToast(
        'info',
        locale === 'zh'
          ? '请在工作台应用内选择接收人'
          : 'Select users inside your workspace',
      )
      return
    }
    setAdminIds(res.users.map((u) => u.userid))
    setLocalUsers((prev) => {
      const nextMap = { ...prev }
      for (const u of res.users) nextMap[u.userid] = u
      return nextMap
    })
  }

  async function handleSave(initBot = false) {
    if (initBot) setInitingBot(true)
    else setSaving(true)
    try {
      const res = await apiRequest<{ settings: AlertSettings }>('/settings', {
        method: 'PATCH',
        json: {
          failureAlertEnabled: enabled,
          debounceMinutes,
          alertAdminUserIds: adminIds,
          initBot,
        },
      })
      onSaved(res.settings)
      await showToast(
        'success',
        initBot
          ? res.settings.botConfigured
            ? locale === 'zh'
              ? '「集成助手」机器人已就绪'
              : 'Bot initialized'
            : locale === 'zh'
              ? '未能自动获取机器人令牌，请确认主程序权限'
              : 'Could not initialize bot'
          : locale === 'zh'
            ? '设置已保存'
            : 'Settings saved',
      )
      if (!initBot) onClose()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setSaving(false)
      setInitingBot(false)
    }
  }

  return (
    <AppDrawer
      open={open}
      onClose={onClose}
      title={t('alertSettingsTitle')}
      widthClass="md:w-[520px]"
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="wh-btn wh-btn-secondary h-10 px-4 text-sm md:h-8 md:text-[13px]"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave(false)}
            className="wh-btn wh-btn-primary h-10 min-w-[84px] px-4 text-sm md:h-8 md:text-[13px]"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : t('save')}
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        {/* 机器人状态 */}
        <div className="rounded-xl bg-block-2 p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary-soft text-primary-text">
                <Bot className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-medium text-foreground">
                  {t('botStatusLabel')}
                </div>
                <div className="text-xs text-text-3">
                  {settings?.botName || '集成助手'} ·{' '}
                  {settings?.botConfigured ? t('botReady') : t('botPending')}
                </div>
              </div>
            </div>
            {!settings?.botConfigured && (
              <button
                type="button"
                disabled={initingBot}
                onClick={() => void handleSave(true)}
                className="wh-btn wh-btn-secondary shrink-0 whitespace-nowrap text-xs"
              >
                {initingBot ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  t('initBotNow')
                )}
              </button>
            )}
          </div>
        </div>

        {/* 失败告警配置 */}
        <div className="space-y-4 border-t border-separator pt-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium text-foreground">
                {t('alertEnabledLabel')}
              </div>
              <div className="text-xs text-text-3">
                {locale === 'zh'
                  ? '验签拒绝或动作执行失败时，通过机器人私信发送排查直达卡片'
                  : 'Send direct bot alert cards when signature or actions fail'}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              onClick={() => setEnabled((v) => !v)}
              className="wh-switch"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-text-2">
              {t('alertDebounceLabel')}
            </label>
            <input
              type="number"
              min={1}
              max={120}
              value={debounceMinutes}
              onChange={(e) =>
                setDebounceMinutes(
                  Math.max(1, Math.min(120, Number(e.target.value) || 5)),
                )
              }
              className="wh-input w-32"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-text-2">
              {t('alertAdminsLabel')}
            </label>
            <div className="flex items-start gap-2">
              <div className="flex min-h-10 min-w-0 flex-1 flex-wrap items-center gap-1.5 rounded-[10px] bg-fill px-2.5 py-1.5 md:min-h-8 md:rounded-[8px] md:py-1">
                {adminIds.length > 0 ? (
                  adminIds.map((uid) => {
                    const u = localUsers[uid] || userMap[uid]
                    return (
                      <span
                        key={uid}
                        className="inline-flex max-w-full items-center gap-0.5 rounded-full bg-block py-0.5 pl-1 pr-1.5 shadow-xs"
                      >
                        <UserChip
                          userid={uid}
                          name={u?.nickname || `用户#${uid}`}
                          avatar={u?.avatar}
                          size="xs"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setAdminIds((prev) =>
                              prev.filter((id) => id !== uid),
                            )
                          }
                          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-text-3 transition-colors hover:bg-fill hover:text-foreground"
                          aria-label={
                            locale === 'zh' ? '移除成员' : 'Remove user'
                          }
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    )
                  })
                ) : (
                  <span className="truncate text-sm text-text-3 md:text-[13px]">
                    {t('noUsersSelected')}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => void handlePickUsers()}
                className="wh-btn wh-btn-secondary shrink-0 whitespace-nowrap"
              >
                <Users className="h-3.5 w-3.5 shrink-0" />
                <span>{t('selectUsers')}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </AppDrawer>
  )
}
