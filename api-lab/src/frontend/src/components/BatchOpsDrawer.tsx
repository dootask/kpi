import { useState } from 'react'
import { FolderInput, Replace, AlertCircle } from 'lucide-react'
import { Drawer } from '@/components/ui/Drawer'
import { AppSelect } from '@/components/ui/AppSelect'
import { api } from '@/lib/api'
import { confirmAction, notifyError, notifySuccess } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { APIRequest, Folder } from '@/lib/types'
import { methodBadgeClass } from '@/lib/utils'

interface BatchOpsDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  collectionId: string
  folders: Folder[]
  requests: APIRequest[]
  onUpdated: () => void
}

export function BatchOpsDrawer({
  open,
  onOpenChange,
  collectionId,
  folders,
  requests,
  onUpdated,
}: BatchOpsDrawerProps) {
  const { locale, t } = useI18n()
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [targetFolderId, setTargetFolderId] = useState('')
  const [oldVar, setOldVar] = useState('')
  const [newVar, setNewVar] = useState('')
  const [busy, setBusy] = useState(false)

  const uncovered = requests.filter((r) => r.exampleCount === 0)

  const toggleId = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  const handleBatchMove = async () => {
    if (selectedIds.length === 0) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '批量移动接口目录' : 'Batch Move Requests',
      content:
        locale === 'zh'
          ? `将选中的 ${selectedIds.length} 条接口移动到所选目标目录，确认执行？`
          : `Move ${selectedIds.length} selected requests to the target folder?`,
      confirmText: t('confirm'),
      cancelText: t('cancel'),
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await api.batchMove(collectionId, selectedIds, targetFolderId)
      await notifySuccess(locale === 'zh' ? `已移动 ${res.moved} 条接口` : `Moved ${res.moved} requests`)
      setSelectedIds([])
      onUpdated()
    } catch (err) {
      await notifyError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const handleRenameVar = async () => {
    if (!oldVar.trim() || !newVar.trim()) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '批量迁移变量名' : 'Batch Rename Variable',
      content:
        locale === 'zh'
          ? `将在当前集合的全部接口中把 {{${oldVar.trim()}}} 替换为 {{${newVar.trim()}}} 并写入修订历史，确认继续？`
          : `Replace {{${oldVar.trim()}}} with {{${newVar.trim()}}} across all requests in this collection?`,
      confirmText: t('confirm'),
      cancelText: t('cancel'),
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await api.batchRenameVar(collectionId, oldVar.trim(), newVar.trim())
      await notifySuccess(
        locale === 'zh'
          ? `已更新 ${res.updated} 条接口的变量引用`
          : `Updated variable references in ${res.updated} requests`,
      )
      setOldVar('')
      setNewVar('')
      onUpdated()
    } catch (err) {
      await notifyError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('batchOps')}
      description={
        locale === 'zh'
          ? '批量改目录、批量迁移 {{变量名}} 以及未覆盖示例接口核查'
          : 'Batch move folders, rename {{variables}}, and inspect uncovered endpoints'
      }
      sizeClassName="md:max-w-xl"
    >
      <div className="space-y-6">
        {/* Batch Move Folder */}
        <section className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
            <FolderInput className="h-4 w-4 text-[var(--primary-text)]" />
            {locale === 'zh' ? '批量修改所属目录' : 'Batch Move to Folder'}
          </div>
          <div className="max-h-44 space-y-1 overflow-y-auto rounded-xl bg-[var(--block-2)] p-2">
            {requests.map((r) => (
              <label
                key={r.id}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs hover:bg-[var(--fill)]"
              >
                <input
                  type="checkbox"
                  checked={selectedIds.includes(r.id)}
                  onChange={() => toggleId(r.id)}
                  className="h-3.5 w-3.5 accent-[var(--brand)]"
                />
                <span className={`w-12 shrink-0 rounded px-1 py-0.5 text-center font-mono text-[10px] font-semibold ${methodBadgeClass(r.method)}`}>
                  {r.method}
                </span>
                <span className="truncate text-[var(--text)]">{r.name}</span>
                <span className="ml-auto truncate font-mono text-[11px] text-[var(--text-3)]">
                  {r.path}
                </span>
              </label>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <AppSelect
              value={targetFolderId}
              onValueChange={setTargetFolderId}
              options={[
                { value: '', label: locale === 'zh' ? '集合根目录（无子目录）' : 'Collection Root' },
                ...folders.map((f) => ({ value: f.id, label: f.name })),
              ]}
              className="flex-1"
            />
            <button
              type="button"
              disabled={busy || selectedIds.length === 0}
              onClick={handleBatchMove}
              className="h-8 shrink-0 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)] disabled:opacity-50"
            >
              {locale === 'zh' ? `移动 (${selectedIds.length})` : `Move (${selectedIds.length})`}
            </button>
          </div>
        </section>

        {/* Batch Rename Variable */}
        <section className="space-y-3 border-t border-[var(--separator)] pt-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
            <Replace className="h-4 w-4 text-[var(--info-text)]" />
            {locale === 'zh' ? '批量迁移变量名' : 'Batch Migrate Variable Name'}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <input
              type="text"
              value={oldVar}
              onChange={(e) => setOldVar(e.target.value)}
              placeholder={locale === 'zh' ? '旧变量名（如 tenant_id）' : 'Old var (e.g. tenant_id)'}
              className="al-input font-mono"
            />
            <input
              type="text"
              value={newVar}
              onChange={(e) => setNewVar(e.target.value)}
              placeholder={locale === 'zh' ? '新变量名（如 org_code）' : 'New var (e.g. org_code)'}
              className="al-input font-mono"
            />
            <button
              type="button"
              disabled={busy || !oldVar.trim() || !newVar.trim()}
              onClick={handleRenameVar}
              className="h-8 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)] disabled:opacity-50"
            >
              {locale === 'zh' ? '执行迁移' : 'Migrate'}
            </button>
          </div>
        </section>

        {/* Uncovered Examples Checklist */}
        <section className="space-y-2 border-t border-[var(--separator)] pt-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
            <AlertCircle className="h-4 w-4 text-[var(--warning-text)]" />
            {locale === 'zh'
              ? `未覆盖脱敏示例清单（${uncovered.length}）`
              : `Requests Missing Examples (${uncovered.length})`}
          </div>
          {uncovered.length === 0 ? (
            <p className="text-xs text-[var(--primary-text)]">
              {locale === 'zh' ? '全部接口均已配备至少一条脱敏示例。' : 'All endpoints have at least one redacted example.'}
            </p>
          ) : (
            <div className="space-y-1 rounded-xl bg-[var(--block-2)] p-2">
              {uncovered.map((r) => (
                <div key={r.id} className="flex items-center gap-2 px-2 py-1 text-xs">
                  <span className={`w-12 shrink-0 rounded px-1 py-0.5 text-center font-mono text-[10px] font-semibold ${methodBadgeClass(r.method)}`}>
                    {r.method}
                  </span>
                  <span className="truncate font-medium text-[var(--text)]">{r.name}</span>
                  <span className="ml-auto font-mono text-[11px] text-[var(--text-3)]">{r.path}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </Drawer>
  )
}
