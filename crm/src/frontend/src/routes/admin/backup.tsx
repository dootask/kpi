import { useEffect, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { Download, HardDriveDownload, RotateCcw, Trash2 } from 'lucide-react'
import { api, ApiError } from '#/lib/api'
import { confirmDialog, downloadFile } from '#/lib/dootask'
import { messageError, messageSuccess } from '#/lib/message'
import { formatDateTime } from '#/lib/format'
import { AdminGate } from '#/components/admin/admin-gate.tsx'
import { SubPageHeader } from '#/components/detail/breadcrumb-bar.tsx'
import { Button } from '#/components/ui/button.tsx'
import { EmptyState, ListSkeleton } from '#/components/ui/misc.tsx'

export const Route = createFileRoute('/admin/backup')({ component: BackupPage })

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

function BackupPage() {
  return (
    <AdminGate>
      <BackupManager />
    </AdminGate>
  )
}

function BackupManager() {
  const [items, setItems] = useState<Array<BackupEntry>>([])
  const [loading, setLoading] = useState(true)
  const [working, setWorking] = useState<string | null>(null)

  async function reload() {
    const res = await api<{ items: Array<BackupEntry> }>('/admin/backups')
    setItems(res.items)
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

  async function handleBackup() {
    setWorking('backup')
    try {
      await api('/admin/backups', { method: 'POST' })
      await reload()
      messageSuccess('备份已生成')
    } catch (e) {
      messageError(e instanceof ApiError ? e.message : '备份失败')
    } finally {
      setWorking(null)
    }
  }

  async function handleDownload(name: string) {
    try {
      const { url } = await api<{ url: string }>(
        `/admin/backups/${encodeURIComponent(name)}`,
      )
      await downloadFile(url)
    } catch (e) {
      messageError(e instanceof ApiError ? e.message : '下载失败')
    }
  }

  async function handleRestore(name: string) {
    const isZip = name.endsWith('.zip')
    const okGo = await confirmDialog({
      title: '还原备份',
      content: isZip
        ? `将用「${name}」覆盖当前数据库与上传附件，现有数据会被替换，确定继续？（被替换的附件目录会另存为 uploads.bak-* 保留）`
        : `将用「${name}」覆盖当前数据库（旧版备份不含附件），现有数据会被替换且不可恢复，确定继续？`,
      okText: '还原',
      cancelText: '取消',
      okType: 'warning',
    })
    if (!okGo) return
    setWorking(`restore:${name}`)
    try {
      await api(`/admin/backups/${encodeURIComponent(name)}`, {
        method: 'POST',
      })
      messageSuccess('已还原，列表数据将在切换页面后刷新')
    } catch (e) {
      messageError(e instanceof ApiError ? e.message : '还原失败')
    } finally {
      setWorking(null)
    }
  }

  async function handleDelete(name: string) {
    const okGo = await confirmDialog({
      title: '删除备份',
      content: `确定删除备份「${name}」？此操作不可恢复。`,
      okText: '删除',
      cancelText: '取消',
      okType: 'danger',
    })
    if (!okGo) return
    setWorking(`delete:${name}`)
    try {
      await api(`/admin/backups/${encodeURIComponent(name)}`, {
        method: 'DELETE',
      })
      await reload()
      messageSuccess('备份已删除')
    } catch (e) {
      messageError(e instanceof ApiError ? e.message : '删除失败')
    } finally {
      setWorking(null)
    }
  }

  return (
    <div className="space-y-4">
      <SubPageHeader
        backTo="/admin"
        backLabel="返回管理"
        title="数据备份"
        actions={
          <Button
            className="rounded-full px-4"
            onClick={handleBackup}
            disabled={working === 'backup'}
          >
            <HardDriveDownload className="size-3.5" />
            {working === 'backup' ? '备份中…' : '立即备份'}
          </Button>
        }
      />

      {loading ? (
        <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
          <ListSkeleton rows={4} divided />
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title="暂无备份"
          hint="点击右上角「立即备份」生成第一份备份"
        />
      ) : (
        <ul className="divide-y divide-[var(--separator)] overflow-hidden rounded-2xl bg-[var(--block)]">
          {items.map((b) => {
            const busy =
              working === `restore:${b.name}` || working === `delete:${b.name}`
            return (
              <li
                key={b.name}
                className="flex flex-wrap items-center gap-3 px-5 py-3.5 transition-colors hover:bg-[var(--fill-subtle)]"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-mono text-sm font-medium text-foreground">
                    {b.name}
                  </p>
                  <p className="mt-0.5 text-xs tabular-nums text-[var(--text-3)]">
                    {formatDateTime(b.createdAt)} · {formatBytes(b.size)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDownload(b.name)}
                  >
                    <Download className="size-3.5" />
                    下载
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleRestore(b.name)}
                    disabled={busy}
                  >
                    <RotateCcw className="size-3.5" />
                    还原
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-[var(--danger-text)] hover:text-[var(--danger-text)]"
                    onClick={() => handleDelete(b.name)}
                    disabled={busy}
                  >
                    <Trash2 className="size-3.5" />
                    删除
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
