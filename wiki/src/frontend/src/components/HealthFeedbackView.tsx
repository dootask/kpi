import { useEffect, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPlus,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  Lock,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  confirmDocReview,
  createExportShortLink,
  fetchSpaceHealth,
  toggleFeedbackResolved,
} from '@/lib/api'
import {
  createWikiTaskSafe,
  downloadDooTaskFile,
  showToast,
} from '@/lib/dootask'
import type { DocFeedback, SpaceHealthResp, WikiSpace } from '@/lib/types'

interface HealthFeedbackViewProps {
  spaces: Array<WikiSpace>
  activeSpaceId: string
  onSelectSpace: (spaceId: string) => void
  onOpenDoc: (spaceId: string, docId: string) => void
  onRefreshSpaces: () => void
}

export default function HealthFeedbackView({
  spaces,
  activeSpaceId,
  onSelectSpace,
  onOpenDoc,
  onRefreshSpaces,
}: HealthFeedbackViewProps) {
  const [data, setData] = useState<SpaceHealthResp | null>(null)
  const [loading, setLoading] = useState(false)
  const [fbFilter, setFbFilter] = useState<'all' | 'negative' | 'unresolved'>(
    'all',
  )
  const [exporting, setExporting] = useState(false)

  const loadHealth = async (sid: string) => {
    if (!sid) return
    setLoading(true)
    try {
      const res = await fetchSpaceHealth(sid)
      setData(res)
    } catch (e) {
      await showToast('error', (e as Error).message || '加载健康与反馈数据失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (activeSpaceId) {
      void loadHealth(activeSpaceId)
    }
  }, [activeSpaceId])

  const handleConfirmReview = async (docId: string) => {
    try {
      await confirmDocReview(docId)
      await showToast('success', '已确认复核并顺延下一保鲜周期')
      await loadHealth(activeSpaceId)
      onRefreshSpaces()
    } catch (e) {
      await showToast('error', (e as Error).message || '确认复核失败')
    }
  }

  const handleToggleResolve = async (fb: DocFeedback) => {
    try {
      await toggleFeedbackResolved(fb.id, !fb.resolved)
      await loadHealth(activeSpaceId)
      await showToast(
        'success',
        fb.resolved ? '已重新打开反馈' : '已标记为已处理',
      )
    } catch (e) {
      await showToast('error', (e as Error).message || '更新状态失败')
    }
  }

  const handleCreateTaskFromFeedback = async (fb: DocFeedback) => {
    const title = `优化帮助文档：《${fb.docTitle}》`
    const content = [
      `来源：对外帮助中心访客反馈（${data?.space.name || ''}）`,
      `文档标题：${fb.docTitle}`,
      `反馈评价：${fb.helpful ? '有帮助' : '没帮助'}`,
      `访客改进建议：${fb.reason || '（未填写具体原因，请排查文档清晰度）'}`,
      `反馈时间：${fb.createdAt.slice(0, 16).replace('T', ' ')}`,
    ].join('\n')
    await createWikiTaskSafe({ name: title, content })
  }

  const handleExportXlsx = async () => {
    if (!data) return
    setExporting(true)
    try {
      // 动态懒加载 xlsx（SheetJS），构造双表工作簿后换取 60 秒一次性短链下载
      const XLSX = await import('xlsx')
      const wb = XLSX.utils.book_new()

      const docRows = data.docStats.map((d) => ({
        文档标题: d.title,
        URL标识: d.slug,
        状态:
          d.status === 'published'
            ? '已发布'
            : d.status === 'needs_review'
              ? '待复核'
              : '草稿',
        是否过期需复核: d.isStale ? '是' : '否',
        维护人: d.ownerName,
        下次复核日期: d.reviewDueAt || '-',
        当前版本: `v${d.versionNum}`,
        累计阅读: d.viewCount,
        必读签收数: d.requireAck ? d.ackCount : '-',
        访客有帮助: d.helpfulYes,
        访客没帮助: d.helpfulNo,
        最近更新: d.updatedAt.slice(0, 16).replace('T', ' '),
      }))
      const wsDocs = XLSX.utils.json_to_sheet(
        docRows.length > 0 ? docRows : [{ 提示: '暂无文档数据' }],
      )
      XLSX.utils.book_append_sheet(wb, wsDocs, '文档健康与阅读统计')

      const fbRows = data.feedbacks.map((f) => ({
        文档标题: f.docTitle,
        评价: f.helpful ? '有帮助' : '没帮助',
        访客建议: f.reason || '-',
        处理状态: f.resolved ? '已处理' : '待处理',
        反馈时间: f.createdAt.slice(0, 16).replace('T', ' '),
      }))
      const wsFb = XLSX.utils.json_to_sheet(
        fbRows.length > 0 ? fbRows : [{ 提示: '暂无访客反馈' }],
      )
      XLSX.utils.book_append_sheet(wb, wsFb, '对外访客反馈明细')

      const base64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string
      const safeSlug = data.space.slug || 'wiki'
      const today = new Date().toISOString().slice(0, 10)
      const filename = `wiki-analytics-${safeSlug}-${today}.xlsx`
      const link = await createExportShortLink({
        filename,
        contentBase64: base64,
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      await downloadDooTaskFile(link.downloadUrl, filename)
      await showToast('success', '已生成运营统计 Excel 报表')
    } catch (e) {
      await showToast('error', (e as Error).message || '导出报表失败')
    } finally {
      setExporting(false)
    }
  }

  const filteredFeedbacks = (data?.feedbacks ?? []).filter((f) => {
    if (fbFilter === 'negative') return !f.helpful
    if (fbFilter === 'unresolved') return !f.helpful && !f.resolved
    return true
  })

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--block)] p-4">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <span className="text-xs font-medium text-[var(--text-2)] whitespace-nowrap">
            当前分析空间
          </span>
          <div className="w-56">
            <AppSelect
              value={activeSpaceId}
              onValueChange={onSelectSpace}
              options={spaces.map((sp) => ({
                value: sp.id,
                label: sp.name,
                icon: sp.isPublic ? (
                  <Globe className="w-3.5 h-3.5 text-[var(--primary-text)]" />
                ) : (
                  <Lock className="w-3.5 h-3.5 text-[var(--text-3)]" />
                ),
              }))}
              aria-label="选择分析空间"
            />
          </div>
        </div>
        <button
          type="button"
          disabled={!data || exporting}
          onClick={handleExportXlsx}
          className="h-10 md:h-8 px-3.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] text-white text-xs font-medium inline-flex items-center gap-1.5 wiki-hover-primary disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          {exporting ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Download className="w-3.5 h-3.5" />
          )}
          <span>导出运营统计 (.xlsx)</span>
        </button>
      </div>

      {loading || !data ? (
        <div className="rounded-2xl bg-[var(--block)] p-12 flex items-center justify-center gap-2 text-xs text-[var(--text-3)]">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>加载空间健康度与访客反馈...</span>
        </div>
      ) : (
        <>
          {/* KPI Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-[var(--block)] p-4 space-y-1 border border-[var(--separator)] card-hover">
              <div className="text-xs text-[var(--text-3)]">已发布 / 文档总数</div>
              <div className="text-2xl font-bold tabular-nums">
                {data.summary.publishedDocs}
                <span className="text-sm font-normal text-[var(--text-3)] ml-1">
                  / {data.summary.totalDocs}
                </span>
              </div>
              <div className="text-[11px] text-[var(--text-3)]">
                累计阅读 {data.summary.totalViews} 次
              </div>
            </div>

            <div className="rounded-2xl bg-[var(--block)] p-4 space-y-1 border border-[var(--separator)] card-hover">
              <div className="text-xs text-[var(--text-3)]">建议复核（保鲜告警）</div>
              <div
                className={`text-2xl font-bold tabular-nums ${
                  data.summary.staleDocs > 0
                    ? 'text-[var(--warning-text)]'
                    : 'text-[var(--primary-text)]'
                }`}
              >
                {data.summary.staleDocs}
              </div>
              <div className="text-[11px] text-[var(--text-3)]">
                {data.summary.staleDocs > 0
                  ? '存在超过复核周期的文档'
                  : '全部文档均在保鲜期内'}
              </div>
            </div>

            <div className="rounded-2xl bg-[var(--block)] p-4 space-y-1 border border-[var(--separator)] card-hover">
              <div className="text-xs text-[var(--text-3)]">公开站帮助满意度</div>
              <div className="text-2xl font-bold tabular-nums text-[var(--primary-text)]">
                {Math.round(data.summary.helpfulRate)}%
              </div>
              <div className="text-[11px] text-[var(--text-3)]">
                有帮助 {data.summary.helpfulYes} · 没帮助{' '}
                {data.summary.helpfulNo}
              </div>
            </div>

            <div className="rounded-2xl bg-[var(--block)] p-4 space-y-1 border border-[var(--separator)] card-hover">
              <div className="text-xs text-[var(--text-3)]">待跟进负向反馈</div>
              <div
                className={`text-2xl font-bold tabular-nums ${
                  data.summary.unresolvedNegative > 0
                    ? 'text-[var(--danger-text)]'
                    : 'text-[var(--text)]'
                }`}
              >
                {data.summary.unresolvedNegative}
              </div>
              <div className="text-[11px] text-[var(--text-3)]">
                可一键转为改进任务
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {/* Left: Stale / Needs Review Docs */}
            <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-3">
              <div className="flex min-h-8 items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-[var(--warning-text)]" />
                  <h3 className="text-sm font-semibold">
                    保鲜期复核提醒（{data.staleDocs.length}）
                  </h3>
                </div>
                <span className="text-[11px] text-[var(--text-3)]">
                  防“文档坟场”
                </span>
              </div>

              {data.staleDocs.length === 0 ? (
                <div className="py-10 text-center space-y-1.5">
                  <CheckCircle2 className="w-7 h-7 text-[var(--primary-text)] mx-auto opacity-80" />
                  <div className="text-xs text-[var(--text-2)]">
                    太棒了！当前空间没有过期或待复核文档
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  {data.staleDocs.map((d) => (
                    <div
                      key={d.id}
                      className="p-3.5 rounded-xl bg-[var(--block-2)] border border-[var(--separator)] flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <button
                          type="button"
                          onClick={() => onOpenDoc(data.space.id, d.id)}
                          className="text-sm font-semibold hover:text-[var(--primary-text)] text-left truncate block max-w-full"
                        >
                          {d.title}
                        </button>
                        <div className="text-[11px] text-[var(--text-3)] flex flex-wrap items-center gap-2">
                          <span>维护人：{d.ownerName || '未指定'}</span>
                          {d.reviewDueAt && (
                            <span className="text-[var(--warning-text)] font-medium">
                              复核到期：{d.reviewDueAt.slice(0, 10)}
                            </span>
                          )}
                          <span>v{d.versionNum}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onOpenDoc(data.space.id, d.id)}
                          className="h-8 px-2.5 rounded-lg bg-[var(--fill-button)] text-xs font-medium wiki-hover-fill inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>查看</span>
                        </button>
                        {data.space.canWrite && (
                          <button
                            type="button"
                            onClick={() => handleConfirmReview(d.id)}
                            className="h-8 px-2.5 rounded-lg bg-[var(--primary-soft)] text-[var(--primary-text)] text-xs font-medium hover:bg-[var(--primary-soft-hover)] whitespace-nowrap"
                          >
                            确认已复核
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Right: Public Visitor Feedback Loop */}
            <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">
                  对外帮助中心访客反馈（{filteredFeedbacks.length}）
                </h3>
                <AppSelect
                  variant="pill"
                  value={fbFilter}
                  onValueChange={(v) =>
                    setFbFilter(v as 'all' | 'negative' | 'unresolved')
                  }
                  className="max-w-[180px]"
                  options={[
                    { value: 'all', label: '全部反馈' },
                    { value: 'negative', label: '仅看没帮助' },
                    { value: 'unresolved', label: '仅看未处理负向' },
                  ]}
                  aria-label="筛选反馈"
                />
              </div>

              {filteredFeedbacks.length === 0 ? (
                <div className="py-10 text-center text-xs text-[var(--text-3)]">
                  暂无符合条件的访客反馈
                </div>
              ) : (
                <div className="space-y-2 max-h-[420px] overflow-y-auto pr-0.5">
                  {filteredFeedbacks.map((fb) => (
                    <div
                      key={fb.id}
                      className="p-3.5 rounded-xl bg-[var(--block-2)] border border-[var(--separator)] space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {fb.helpful ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--primary-soft)] text-[var(--primary-text)] text-[11px] font-medium shrink-0">
                              <ThumbsUp className="w-3 h-3" />
                              有帮助
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--danger-soft)] text-[var(--danger-text)] text-[11px] font-medium shrink-0">
                              <ThumbsDown className="w-3 h-3" />
                              没帮助
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenDoc(fb.spaceId, fb.docId)}
                            className="text-xs font-semibold hover:text-[var(--primary-text)] truncate"
                          >
                            {fb.docTitle}
                          </button>
                        </div>
                        <span className="text-[11px] text-[var(--text-3)] whitespace-nowrap shrink-0">
                          {fb.createdAt.slice(0, 16).replace('T', ' ')}
                        </span>
                      </div>

                      {fb.reason && (
                        <p className="text-xs text-[var(--text-2)] bg-[var(--block)] px-3 py-2 rounded-lg leading-relaxed">
                          {fb.reason}
                        </p>
                      )}

                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleCreateTaskFromFeedback(fb)}
                          className="h-7 px-2.5 rounded-lg bg-[var(--fill-button)] text-[11px] font-medium inline-flex items-center gap-1 wiki-hover-fill whitespace-nowrap"
                        >
                          <ClipboardPlus className="w-3 h-3" />
                          <span>转改进任务</span>
                        </button>
                        {data.space.canWrite && (
                          <button
                            type="button"
                            onClick={() => handleToggleResolve(fb)}
                            className={`h-7 px-2.5 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors ${
                              fb.resolved
                                ? 'bg-[var(--fill)] text-[var(--text-3)]'
                                : 'bg-[var(--primary-soft)] text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]'
                            }`}
                          >
                            {fb.resolved ? '已处理（可重开）' : '标记已处理'}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
