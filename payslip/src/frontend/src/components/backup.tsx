import { useCallback, useEffect, useState } from 'react'
import {
  Download,
  HardDriveDownload,
  RotateCcw,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import { api, ApiError } from '#/lib/api'
import { alertError, confirm, downloadFile, toastSuccess } from '#/lib/dootask'
import { useT } from '#/lib/i18n'
import { formatDateTime } from '#/lib/format'
import { SideDrawer } from '#/components/responsive-modal'
import { Button } from '#/components/ui/button'
import { EmptyState, Loading } from '#/components/ui/misc'
import { Alert, AlertDescription } from '#/components/ui/alert'

interface BackupEntry {
  name: string
  size: number
  createdAt: string
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

/**
 * 数据备份管理（管理员）：一键备份整库（含手写签名/异议/审计/设置）、下载到本地、还原、删除。
 * 备份文件存于数据卷内 data/backups/，每日自动备份保留最近 7 份；
 * 务必定期「下载」到卷外，否则数据卷损坏时备份会一起丢失。
 */
export function BackupModal({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useT()
  const [items, setItems] = useState<Array<BackupEntry> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [working, setWorking] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const res = await api<{ items: Array<BackupEntry> }>('/backups')
      setItems(res.items)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('backup.loadFailed'))
      setItems(null)
    }
  }, [t])

  useEffect(() => {
    if (!open) return
    setItems(null)
    void load()
  }, [open, load])

  async function handleBackup() {
    setWorking('backup')
    try {
      await api('/backups', { method: 'POST' })
      await load()
      await toastSuccess(t('backup.created'))
    } catch (e) {
      await alertError({
        title: t('backup.createFailed'),
        content: e instanceof ApiError ? e.message : t('backup.retryLater'),
      })
    } finally {
      setWorking(null)
    }
  }

  async function handleDownload(name: string) {
    setWorking(`dl:${name}`)
    try {
      await downloadFile(`/backups/${encodeURIComponent(name)}`)
    } catch (e) {
      await alertError({
        title: t('backup.downloadFailed'),
        content: e instanceof ApiError ? e.message : t('backup.retryLater'),
      })
    } finally {
      setWorking(null)
    }
  }

  async function handleRestore(name: string) {
    const okGo = await confirm({
      title: t('backup.restoreConfirmTitle'),
      content: t('backup.restoreConfirmContent', { name }),
      confirmText: t('backup.restore'),
      destructive: true,
    })
    if (!okGo) return
    setWorking(`restore:${name}`)
    try {
      await api(`/backups/${encodeURIComponent(name)}`, { method: 'POST' })
      await toastSuccess(t('backup.restored'))
    } catch (e) {
      await alertError({
        title: t('backup.restoreFailed'),
        content: e instanceof ApiError ? e.message : t('backup.retryLater'),
      })
    } finally {
      setWorking(null)
    }
  }

  async function handleDelete(name: string) {
    const okGo = await confirm({
      title: t('backup.deleteConfirmTitle'),
      content: t('backup.deleteConfirmContent', { name }),
      confirmText: t('common.delete'),
      destructive: true,
    })
    if (!okGo) return
    setWorking(`del:${name}`)
    try {
      await api(`/backups/${encodeURIComponent(name)}`, { method: 'DELETE' })
      await load()
      await toastSuccess(t('backup.deleted'))
    } catch (e) {
      await alertError({
        title: t('backup.deleteFailed'),
        content: e instanceof ApiError ? e.message : t('backup.retryLater'),
      })
    } finally {
      setWorking(null)
    }
  }

  return (
    <SideDrawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('backup.title')}
      description={t('backup.description')}
      className="sm:max-w-[640px]"
      footer={
        <Button
          size="sm"
          onClick={handleBackup}
          disabled={working === 'backup'}
        >
          <HardDriveDownload className="size-4" />
          {working === 'backup' ? t('backup.creating') : t('backup.create')}
        </Button>
      }
    >
      <div className="space-y-3">
        <p className="rounded-xl bg-[var(--fill)] px-3.5 py-2.5 text-xs leading-relaxed text-text-2">
          {t('backup.volumeHint')}
        </p>

        {items === null && !error ? (
          <Loading />
        ) : error ? (
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : !items || items.length === 0 ? (
          <EmptyState
            title={t('backup.empty')}
            hint={t('backup.emptyHint')}
          />
        ) : (
          <ul className="divide-y divide-[var(--separator)]">
            {items.map((b) => {
              const busy =
                working === `restore:${b.name}` ||
                working === `del:${b.name}` ||
                working === `dl:${b.name}`
              return (
                <li
                  key={b.name}
                  className="flex flex-wrap items-center gap-3 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-mono text-sm font-medium">
                      {b.name}
                    </p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {formatDateTime(b.createdAt)} · {formatBytes(b.size)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleDownload(b.name)}
                      disabled={busy}
                    >
                      <Download className="size-4" />
                      {t('common.download')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleRestore(b.name)}
                      disabled={busy}
                    >
                      <RotateCcw className="size-4" />
                      {t('backup.restore')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      onClick={() => handleDelete(b.name)}
                      disabled={busy}
                    >
                      <Trash2 className="size-4" />
                      {t('common.delete')}
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </SideDrawer>
  )
}
