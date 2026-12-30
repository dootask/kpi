import { Clock, Server, ShieldCheck, Trash2 } from 'lucide-react'
import { Drawer } from './Drawer'
import { api, type OperationRecord } from '@/lib/api'
import { confirmAction, notify } from '@/lib/host-bridge'
import { type MessageKey, useI18n } from '@/lib/i18n'
import { cn, formatBytes, formatDuration } from '@/lib/utils'

interface HistoryDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  items: OperationRecord[]
  hostConnected: boolean
  onChanged: () => void
}

function formatTime(iso: string, lang: 'zh' | 'en'): string {
  try {
    const d = new Date(iso)
    return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d)
  } catch {
    return iso
  }
}

export function HistoryDrawer({
  open,
  onOpenChange,
  items,
  hostConnected,
  onChanged,
}: HistoryDrawerProps) {
  const { lang, t } = useI18n()

  const opLabel = (op: string) => {
    const key = `op_${op}` as MessageKey
    return t(key) || op
  }

  const handleDeleteOne = async (item: OperationRecord) => {
    const ok = await confirmAction({
      title: t('historyDeleteConfirmTitle'),
      message: t('historyDeleteConfirmMsg', { name: item.fileName }),
      danger: true,
      confirmText: t('delete'),
      cancelText: t('cancel'),
    })
    if (!ok) return
    try {
      await api.deleteHistoryItem(item.id)
      notify.success(t('historyDeleted'))
      onChanged()
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('errGeneric'))
    }
  }

  const handleClearAll = async () => {
    const ok = await confirmAction({
      title: t('historyClearConfirmTitle'),
      message: t('historyClearConfirmMsg', { n: items.length }),
      danger: true,
      confirmText: t('historyClearAll'),
      cancelText: t('cancel'),
    })
    if (!ok) return
    try {
      await api.clearHistory()
      notify.success(t('historyCleared'))
      onChanged()
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('errGeneric'))
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('historyDrawerTitle')}
      description={t('historyDrawerDesc')}
      footer={
        items.length > 0 && hostConnected ? (
          <button
            type="button"
            onClick={handleClearAll}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] transition-colors hover:opacity-90"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t('historyClearAll')}
          </button>
        ) : undefined
      }
    >
      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-14 text-center">
          <Clock className="h-8 w-8 text-[var(--text-4)]" />
          <p className="mt-3 text-sm text-[var(--text-3)]">
            {t('historyEmpty')}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[var(--separator)]">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex items-start justify-between gap-3 py-3"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate text-sm font-medium text-[var(--text)]">
                    {item.fileName}
                  </span>
                  <span
                    className={cn(
                      'inline-flex h-5 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-medium',
                      item.executionMode === 'local'
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--info-soft)] text-[var(--info-text)]',
                    )}
                  >
                    {item.executionMode === 'local' ? (
                      <ShieldCheck className="h-3 w-3" />
                    ) : (
                      <Server className="h-3 w-3" />
                    )}
                    {item.executionMode === 'local'
                      ? t('modeLocal')
                      : t('modeServer')}
                  </span>
                  <span
                    className={cn(
                      'inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-medium',
                      item.status === 'success'
                        ? 'bg-[var(--fill)] text-[var(--text-2)]'
                        : 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
                    )}
                  >
                    {opLabel(item.operation)}
                  </span>
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-3)] tabular-nums">
                  {item.fileSize > 0 && (
                    <span>
                      {formatBytes(item.fileSize)}
                      {item.outputSize > 0
                        ? ` → ${formatBytes(item.outputSize)}`
                        : ''}
                    </span>
                  )}
                  {item.pageCount > 0 && (
                    <span>{t('pagesCount', { n: item.pageCount })}</span>
                  )}
                  {item.durationMs > 0 && (
                    <span>{formatDuration(item.durationMs)}</span>
                  )}
                  {item.summary && (
                    <span className="text-[var(--text-2)]">{item.summary}</span>
                  )}
                  <span>{formatTime(item.createdAt, lang)}</span>
                </div>
              </div>

              {hostConnected && (
                <button
                  type="button"
                  onClick={() => handleDeleteOne(item)}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                  aria-label={t('delete')}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </Drawer>
  )
}
