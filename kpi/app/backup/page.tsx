"use client"

import { PageHeader } from "@/components/page-header"
import { useState, useEffect, useCallback } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { primaryCtaClass } from "@/components/ui/controls"
import { Download, RotateCcw, Trash2, Database, HardDrive } from "lucide-react"
import { LoadingInline } from "@/components/loading"
import { backupApi, type BackupHistory } from "@/lib/api"
import { useAppContext } from "@/lib/app-context"
import { downloadFile, toast } from "@/lib/dootask"

export default function BackupPage() {
  const { Confirm } = useAppContext()
  const [backups, setBackups] = useState<BackupHistory[]>([])
  const [loading, setLoading] = useState(true)
  const [backupLoading, setBackupLoading] = useState(false)

  const fetchBackups = useCallback(async () => {
    try {
      setLoading(true)
      const response = await backupApi.getHistory()
      setBackups(response.data || [])
    } catch (error) {
      console.error("获取备份历史失败:", error)
      toast.error("获取备份历史失败")
      setBackups([])
    } finally {
      setLoading(false)
    }
  }, [])

  const createBackup = async () => {
    try {
      setBackupLoading(true)
      const result = await backupApi.create()
      toast.success(result.message || "备份创建成功")
      fetchBackups()
    } catch (error) {
      console.error("创建备份失败:", error)
      toast.error("创建备份失败")
    } finally {
      setBackupLoading(false)
    }
  }

  const downloadBackup = async (download_url: string) => {
    try {
      await downloadFile(download_url)
    } catch (error) {
      console.error("下载备份失败:", error)
      toast.error(error instanceof Error ? error.message : "下载备份失败")
    }
  }

  const restoreBackup = async (fileName: string) => {
    try {
      const result = await backupApi.restore(fileName)
      toast.success(result.message || "数据库恢复成功")
      setTimeout(() => {
        window.location.reload()
      }, 2000)
    } catch (error) {
      console.error("恢复备份失败:", error)
      toast.error(error instanceof Error ? error.message : "恢复备份失败")
    }
  }

  const deleteBackup = async (fileName: string) => {
    try {
      const result = await backupApi.delete(fileName)
      toast.success(result.message || "备份删除成功")
      fetchBackups()
    } catch (error) {
      console.error("删除备份失败:", error)
      toast.error(error instanceof Error ? error.message : "删除备份失败")
    }
  }

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return "0 Bytes"
    const k = 1024
    const sizes = ["Bytes", "KB", "MB", "GB"]
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i]
  }

  const formatDateTime = (dateString: string) => {
    const date = new Date(dateString)
    return date.toLocaleString("zh-CN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
  }

  useEffect(() => {
    fetchBackups()
  }, [fetchBackups])

  return (
    <div className="space-y-3.5 pb-6">
      <PageHeader>
        <button type="button" onClick={createBackup} disabled={backupLoading} className={primaryCtaClass}>
          <HardDrive className="h-3.5 w-3.5 shrink-0" />
          <span>{backupLoading ? "备份中..." : "一键备份"}</span>
        </button>
      </PageHeader>

      {/* 创建备份卡片 */}
      <Card className="py-4">
        <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
              <Database className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-[15px] font-semibold text-foreground">数据库备份</h2>
              <p className="mt-0.5 text-xs leading-relaxed text-text-2">
                点击一键创建当前数据库的完整备份，所有业务数据将被安全保存到备份文件中。
              </p>
            </div>
          </div>
          <Button onClick={createBackup} disabled={backupLoading} className="shrink-0 rounded-full">
            {backupLoading ? <LoadingInline /> : <HardDrive className="size-3.5" />}
            {backupLoading ? "正在创建备份..." : "立即备份"}
          </Button>
        </CardContent>
      </Card>

      {/* 备份历史卡片 */}
      <Card className="overflow-hidden pb-0">
        <CardHeader>
          <CardTitle>备份历史</CardTitle>
        </CardHeader>
        <CardContent className="px-0">
          {loading ? (
            <div className="flex items-center justify-center py-10">
              <LoadingInline message="加载中..." />
            </div>
          ) : !backups || backups.length === 0 ? (
            <div className="py-12 text-center text-text-3">
              <Database className="mx-auto mb-3 h-10 w-10 opacity-50" />
              <p className="text-sm font-medium text-foreground">暂无备份记录</p>
              <p className="mt-1 text-xs">点击&ldquo;一键备份&rdquo;创建第一个备份</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>文件名</TableHead>
                  <TableHead>文件大小</TableHead>
                  <TableHead>文件类型</TableHead>
                  <TableHead>创建时间</TableHead>
                  <TableHead className="text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {backups.map(backup => (
                  <TableRow key={backup.file_name}>
                    <TableCell className="font-medium text-foreground">{backup.file_name}</TableCell>
                    <TableCell>
                      <Badge variant="secondary" className="tabular-nums">
                        {formatFileSize(backup.file_size)}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant={backup.file_type === "db" ? "default" : "secondary"}>
                        {backup.file_type === "db" ? "数据库文件" : "SQL脚本"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-text-2 tabular-nums">
                      {formatDateTime(backup.created_at)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          variant="outline"
                          size="icon-sm"
                          onClick={() => downloadBackup(backup.download_url)}
                          aria-label="下载备份"
                        >
                          <Download className="size-3.5" />
                        </Button>
                        <Button
                          variant="outline"
                          size="icon-sm"
                          aria-label="恢复备份"
                          onClick={async () => {
                            const ok = await Confirm({
                              title: "确认恢复数据库",
                              message: `您即将从备份文件「${backup.file_name}」恢复数据库。此操作将覆盖当前所有数据，且不可撤销。\n\n请确保您了解此操作的后果！`,
                              confirmText: "确认恢复",
                              okType: "danger",
                            })
                            if (ok) await restoreBackup(backup.file_name)
                          }}
                        >
                          <RotateCcw className="size-3.5" />
                        </Button>
                        <Button
                          variant="outline"
                          size="icon-sm"
                          aria-label="删除备份"
                          onClick={async () => {
                            const ok = await Confirm({
                              title: "确认删除备份",
                              message: `您即将删除备份文件「${backup.file_name}」。此操作不可撤销。`,
                              confirmText: "删除",
                              okType: "danger",
                            })
                            if (ok) await deleteBackup(backup.file_name)
                          }}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
