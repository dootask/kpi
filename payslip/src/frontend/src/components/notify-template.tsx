import { useEffect, useState } from 'react'
import { Wand2 } from 'lucide-react'
import { api, ApiError } from '#/lib/api'
import { alertError, toastSuccess } from '#/lib/dootask'
import { t as tt, useT } from '#/lib/i18n'
import { formatMoney, formatPeriod } from '#/lib/format'
import { SideDrawer } from '#/components/responsive-modal'
import { Button } from '#/components/ui/button'
import { Textarea } from '#/components/ui/textarea'
import { Badge } from '#/components/ui/badge'
import { Loading } from '#/components/ui/misc'

type Mode = 'zh' | 'en' | 'custom'

interface Placeholder {
  key: string
  label: string
}
interface NotifyConfig {
  type: string
  audience: 'employee' | 'admins'
  label: string
  desc: string
  mode: Mode
  custom: string | null
  builtinZh: string
  builtinEn: string
  placeholders: Array<Placeholder>
}

// 预览样例值（覆盖所有类型可能用到的占位）。渲染期取词，随语言切换。
function sampleValues(): Record<string, string> {
  return {
    nickname: tt('template.sampleNickname'),
    employee: tt('template.sampleNickname'),
    period: formatPeriod('2026-06'),
    gross: formatMoney(1_500_000),
    deduction: formatMoney(230_000),
    net: formatMoney(1_270_000),
    remark: tt('template.sampleRemark'),
    message: tt('template.sampleMessage'),
    reply: tt('template.sampleReply'),
  }
}

function render(tpl: string): string {
  const sample = sampleValues()
  return (
    tpl.replace(/\{(\w+)\}/g, (m, k: string) => (k in sample ? sample[k] : m)) +
    tt('template.previewEntry')
  )
}

/**
 * 通知模板中心：每类机器人通知（发放/备注/催办/异议提交/异议处理）三选一——
 * 中文 / 英文（系统内置、只读可预览）或 自定义（可编辑、单语言、固定快照）。
 */
export function NotifyTemplateModal({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useT()
  const [items, setItems] = useState<Array<NotifyConfig> | null>(null)
  const [selected, setSelected] = useState<string>('')
  const [mode, setMode] = useState<Mode>('zh')
  const [custom, setCustom] = useState('')
  const [saving, setSaving] = useState(false)

  const cur = items?.find((it) => it.type === selected) ?? null

  // 切换到某类型：载入其当前模式与自定义内容到草稿。
  function selectType(it: NotifyConfig) {
    setSelected(it.type)
    setMode(it.mode)
    setCustom(it.custom ?? '')
  }

  useEffect(() => {
    if (!open) return
    setItems(null)
    api<{ items: Array<NotifyConfig> }>('/settings/notify-template')
      .then((res) => {
        setItems(res.items)
        const first = res.items[0]
        if (first) {
          setSelected(first.type)
          setMode(first.mode)
          setCustom(first.custom ?? '')
        }
      })
      .catch(async (e) => {
        await alertError({
          title: t('template.notifyLoadFailed'),
          content: e instanceof ApiError ? e.message : t('template.retryLater'),
        })
        onOpenChange(false)
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // 切模式：进入「自定义」且内容为空时，用当前所看语言的系统模板预填，便于在其基础上改。
  function changeMode(next: Mode) {
    if (next === 'custom' && !custom.trim() && cur) {
      setCustom(mode === 'en' ? cur.builtinEn : cur.builtinZh)
    }
    setMode(next)
  }

  // 用系统模板填充自定义编辑框（基于当前所看/上次系统语言）。
  function fillFromBuiltin() {
    if (!cur) return
    setCustom(mode === 'en' ? cur.builtinEn : cur.builtinZh)
  }

  // 当前要展示/预览的文本：自定义看草稿，否则看对应语言内置。
  const shown =
    mode === 'custom'
      ? custom
      : mode === 'en'
        ? (cur?.builtinEn ?? '')
        : (cur?.builtinZh ?? '')

  async function save() {
    if (!cur) return
    setSaving(true)
    try {
      const res = await api<{ items: Array<NotifyConfig> }>(
        '/settings/notify-template',
        {
          method: 'PUT',
          json: {
            type: cur.type,
            mode,
            custom: mode === 'custom' ? custom : undefined,
          },
        },
      )
      setItems(res.items)
      await toastSuccess(t('template.notifySaved'))
      onOpenChange(false)
    } catch (e) {
      await alertError({
        title: t('template.notifySaveFailed'),
        content: e instanceof ApiError ? e.message : t('template.retryLater'),
      })
    } finally {
      setSaving(false)
    }
  }

  const MODES: Array<Mode> = ['zh', 'en', 'custom']
  const customEmpty = mode === 'custom' && !custom.trim()

  return (
    <SideDrawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('template.notifyTitle')}
      description={t('template.notifyCenterDesc')}
      className="sm:max-w-[780px]"
      footer={
        cur ? (
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              {tt('common.cancel')}
            </Button>
            <Button
              type="button"
              onClick={save}
              disabled={saving || customEmpty}
            >
              {saving ? tt('common.saving') : tt('common.save')}
            </Button>
          </>
        ) : undefined
      }
    >
      {items === null ? (
        <Loading />
      ) : (
        <div className="grid gap-4 sm:grid-cols-[180px_1fr]">
          {/* 通知类型：移动端横向可滑动 tab，桌面端竖向列表 */}
          <div>
            <p className="hidden px-1 pb-1 text-xs font-medium text-muted-foreground sm:block">
              {t('template.typeListLabel')}
            </p>
            <div className="ps-no-scrollbar -mx-1 flex gap-1 overflow-x-auto px-1 pb-1 sm:mx-0 sm:flex-col sm:overflow-visible sm:px-0 sm:pb-0">
              {items.map((it) => (
                <button
                  key={it.type}
                  type="button"
                  onClick={() => selectType(it)}
                  className={`shrink-0 whitespace-nowrap rounded-xl px-3 py-2 text-left text-[13px] font-medium transition-colors sm:w-full sm:shrink ${
                    it.type === selected
                      ? 'bg-[var(--primary-soft)] font-semibold text-[var(--primary-text)]'
                      : 'bg-[var(--fill)] text-text-2 ps-hover-fill sm:bg-transparent'
                  }`}
                >
                  {it.label}
                </button>
              ))}
            </div>
          </div>

          {/* 右：所选类型的模式与内容 */}
          {cur && (
            <div className="space-y-3">
              <div className="space-y-1">
                <p className="text-sm text-muted-foreground">{cur.desc}</p>
                <Badge variant="secondary">
                  {cur.audience === 'admins'
                    ? t('template.audience.admins')
                    : t('template.audience.employee')}
                </Badge>
              </div>

              {/* 三选一：中文 / 英文 / 自定义 分段胶囊 */}
              <div className="inline-flex items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5">
                {MODES.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => changeMode(m)}
                    className={`inline-flex h-7 items-center justify-center rounded-[10px] px-3 text-xs transition-all ${
                      mode === m
                        ? 'bg-[var(--segment)] font-semibold text-foreground shadow-[var(--segment-shadow)]'
                        : 'font-medium text-text-2 hover:text-foreground'
                    }`}
                  >
                    {t(`template.mode.${m}`)}
                  </button>
                ))}
              </div>

              {mode === 'custom' ? (
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">
                    {t('template.mode.customHint')}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {cur.placeholders.map((p) => (
                      <Badge
                        key={p.key}
                        variant="secondary"
                        className="cursor-pointer font-mono"
                        title={t('template.placeholderInsertHint', {
                          label: p.label,
                        })}
                        onClick={() => setCustom((v) => `${v}{${p.key}}`)}
                      >
                        {`{${p.key}}`}
                      </Badge>
                    ))}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-6"
                      onClick={fillFromBuiltin}
                    >
                      <Wand2 className="size-3.5" /> {t('template.customizeFrom')}
                    </Button>
                  </div>
                  <Textarea
                    value={custom}
                    onChange={(e) => setCustom(e.target.value)}
                    className="min-h-40 font-mono text-xs"
                  />
                </div>
              ) : (
                <div className="space-y-1.5">
                  <p className="text-xs text-muted-foreground">
                    {t('template.mode.systemHint')}
                  </p>
                  <div className="min-h-40 overflow-auto rounded-xl bg-[var(--fill-subtle)] p-3.5 font-mono text-xs whitespace-pre-wrap">
                    {shown}
                  </div>
                </div>
              )}

              {/* 预览 */}
              <div className="space-y-1.5">
                <p className="text-sm font-medium">{t('template.previewLabel')}</p>
                <div className="overflow-auto rounded-xl bg-[var(--fill)] p-3.5 text-sm whitespace-pre-wrap">
                  {render(shown)}
                </div>
              </div>

              <p className="text-xs text-muted-foreground">
                {t('template.mixedLangNote')}
              </p>
            </div>
          )}
        </div>
      )}
    </SideDrawer>
  )
}
