import { useEffect, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { Bot, CheckCircle2 } from 'lucide-react'
import { api, ApiError } from '#/lib/api'
import { messageError, messageSuccess } from '#/lib/message'
import { useDraft } from '#/lib/draft'
import { AdminGate } from '#/components/admin/admin-gate.tsx'
import { SubPageHeader } from '#/components/detail/breadcrumb-bar.tsx'
import { Button } from '#/components/ui/button.tsx'
import { Card, CardContent } from '#/components/ui/card.tsx'
import { Input } from '#/components/ui/input.tsx'
import { Field } from '#/components/ui/form-field.tsx'
import { DraftNotice, Loading } from '#/components/ui/misc.tsx'

const DEFAULT_BOT_NAME = 'CRM机器人'

export const Route = createFileRoute('/admin/settings')({
  component: SettingsPage,
})

interface NotifySettings {
  bot_configured: boolean
  bot_userid: number | null
  bot_name: string | null
  notify_enabled: boolean
}

function SettingsPage() {
  return (
    <AdminGate>
      <SettingsManager />
    </AdminGate>
  )
}

function SettingsManager() {
  const [data, setData] = useState<NotifySettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [name, setName] = useState('')
  const [savingName, setSavingName] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [toggling, setToggling] = useState(false)
  // 机器人名称没保存的改动存草稿；保存后和已存名称一致，草稿自动删掉
  const savedName = data?.bot_name || DEFAULT_BOT_NAME
  const nameDraft = useDraft(
    data ? 'settings:bot-name' : null,
    name,
    savedName,
    setName,
  )

  async function reload() {
    const res = await api<NotifySettings>('/admin/settings')
    setData(res)
    setName(res.bot_name || DEFAULT_BOT_NAME)
  }

  async function saveName() {
    const v = name.trim()
    if (v.length < 2 || v.length > 20) {
      messageError('机器人名称需 2-20 个字符')
      return
    }
    setSavingName(true)
    try {
      const res = await api<NotifySettings>('/admin/settings', {
        method: 'PUT',
        json: { bot_name: v },
      })
      setData(res)
      setName(res.bot_name || DEFAULT_BOT_NAME)
      messageSuccess('已保存机器人名称')
    } catch (e) {
      messageError(e instanceof ApiError ? e.message : '保存失败')
    } finally {
      setSavingName(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    reload()
      .catch((e) => {
        if (!cancelled)
          messageError(e instanceof ApiError ? e.message : '加载失败')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  // 清除已缓存的机器人：下次关联任务时会用操作人账号重新自动创建。
  async function resetBot() {
    setResetting(true)
    try {
      const res = await api<NotifySettings>('/admin/settings', {
        method: 'PUT',
        json: { bot_token: '' },
      })
      setData(res)
      messageSuccess('已重置，下次关联任务时会重新创建机器人')
    } catch (e) {
      messageError(e instanceof ApiError ? e.message : '操作失败')
    } finally {
      setResetting(false)
    }
  }

  async function toggleNotify() {
    if (!data) return
    setToggling(true)
    try {
      const res = await api<NotifySettings>('/admin/settings', {
        method: 'PUT',
        json: { notify_enabled: !data.notify_enabled },
      })
      setData(res)
      messageSuccess(res.notify_enabled ? '已开启动态推送' : '已关闭动态推送')
    } catch (e) {
      messageError(e instanceof ApiError ? e.message : '操作失败')
    } finally {
      setToggling(false)
    }
  }

  if (loading || !data) {
    return (
      <div className="space-y-4">
        <SubPageHeader backTo="/admin" backLabel="返回管理" title="动态推送" />
        <Loading />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <SubPageHeader backTo="/admin" backLabel="返回管理" title="动态推送" />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardContent className="space-y-3.5">
            <div className="flex items-center gap-2.5 text-[15px] font-semibold">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--info-soft)] text-[var(--info-text)]">
                <Bot className="size-4" />
              </span>
              <span>CRM 机器人</span>
            </div>
            <Field
              label="机器人名称"
              hint="动态以该名称的机器人身份发送；修改后会同步重命名已创建的机器人。"
            >
              {nameDraft.restored && (
                <DraftNotice onClear={() => setName(savedName)} />
              )}
              <div className="flex gap-2">
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={DEFAULT_BOT_NAME}
                  maxLength={20}
                />
                <Button
                  className="rounded-full px-4"
                  onClick={saveName}
                  disabled={savingName}
                >
                  {savingName ? '保存中…' : '保存'}
                </Button>
              </div>
            </Field>
            {data.bot_configured ? (
              <>
                <p className="flex items-center gap-1.5 text-sm font-medium text-[var(--primary-text)]">
                  <CheckCircle2 className="size-4 shrink-0" />
                  已就绪：{data.bot_name}（#{data.bot_userid}）
                </p>
                <p className="text-xs leading-relaxed text-[var(--text-2)]">
                  动态以该机器人身份发送。如机器人异常，可重置后在下次关联任务时重新创建。
                </p>
                <Button
                  variant="soft-destructive"
                  size="sm"
                  className="rounded-full px-3.5"
                  disabled={resetting}
                  onClick={resetBot}
                >
                  {resetting ? '重置中…' : '重置机器人'}
                </Button>
              </>
            ) : (
              <p className="text-xs leading-relaxed text-[var(--text-2)]">
                无需手动配置：首次关联任务时，会用你的账号自动创建一个「CRM机器人」并接入任务群，之后复用。
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[15px] font-semibold text-foreground">
                动态推送总开关
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-2)]">
                关闭后不再向任务聊天发送任何 CRM 动态与到期提醒。
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={data.notify_enabled}
              aria-label="动态推送总开关"
              disabled={toggling}
              onClick={toggleNotify}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                data.notify_enabled
                  ? 'bg-[var(--brand)]'
                  : 'bg-[var(--fill-strong)]'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                  data.notify_enabled ? 'translate-x-5.5' : 'translate-x-0.5'
                }`}
              />
            </button>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
