"use client"

import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Input } from "@/components/ui/input"
import { useState } from "react"

export interface PaginationProps {
  currentPage: number
  totalPages: number
  pageSize: number
  totalItems: number
  onPageChange: (page: number) => void
  onPageSizeChange: (pageSize: number) => void
  pageSizeOptions?: number[]
  showQuickJumper?: boolean
  showSizeChanger?: boolean
  showTotal?: boolean
  className?: string
}

export function Pagination({
  currentPage,
  totalPages,
  pageSize,
  totalItems,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 50, 100],
  showQuickJumper = true,
  showSizeChanger = true,
  showTotal = true,
  className = "",
}: PaginationProps) {
  const [jumpPage, setJumpPage] = useState("")

  // 计算显示的页码范围
  const getVisiblePages = () => {
    const delta = 2 // 当前页前后显示的页数
    const range = []
    const rangeWithDots = []

    // 计算显示范围
    const start = Math.max(2, currentPage - delta)
    const end = Math.min(totalPages - 1, currentPage + delta)

    for (let i = start; i <= end; i++) {
      range.push(i)
    }

    // 添加第一页
    if (start > 2) {
      rangeWithDots.push(1, "...")
    } else if (start === 2) {
      rangeWithDots.push(1)
    } else {
      rangeWithDots.push(1)
    }

    // 添加中间页码
    rangeWithDots.push(...range)

    // 添加最后一页
    if (end < totalPages - 1) {
      rangeWithDots.push("...", totalPages)
    } else if (end === totalPages - 1) {
      rangeWithDots.push(totalPages)
    } else if (totalPages > 1) {
      // 如果总页数大于1且end等于totalPages，说明最后一页已经包含在range中了
      if (!range.includes(totalPages)) {
        rangeWithDots.push(totalPages)
      }
    }

    return rangeWithDots
  }

  const handleJumpToPage = () => {
    const page = parseInt(jumpPage)
    if (page >= 1 && page <= totalPages) {
      onPageChange(page)
      setJumpPage("")
    }
  }

  const visiblePages = getVisiblePages()

  if (totalItems === 0) {
    return null
  }

  return (
    <div className={`flex flex-col flex-wrap items-center justify-between gap-3 px-4 py-3 sm:flex-row sm:px-5 ${className}`}>
      {/* 总数信息 */}
      {showTotal && (
        <div className="text-xs text-text-3 tabular-nums">
          共 {totalItems} 条记录，第 {currentPage} / {totalPages} 页
        </div>
      )}

      {/* 分页控件 */}
      <div className="flex flex-wrap items-center justify-center gap-3">
        {/* 每页条数选择器 */}
        {showSizeChanger && (
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-text-3">每页</span>
            <Select value={pageSize.toString()} onValueChange={value => onPageSizeChange(parseInt(value))}>
              <SelectTrigger size="sm" className="h-7 rounded-full px-2.5 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {pageSizeOptions.map(size => (
                  <SelectItem key={size} value={size.toString()}>
                    {size}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-text-3">条</span>
          </div>
        )}

        {/* 页码导航 */}
        {totalPages > 1 && (
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon-sm"
              onClick={() => onPageChange(1)}
              disabled={currentPage === 1}
              className="hidden h-7 w-7 rounded-full sm:flex"
            >
              <ChevronsLeft className="h-3.5 w-3.5" />
            </Button>

            <Button
              variant="outline"
              size="icon-sm"
              onClick={() => onPageChange(currentPage - 1)}
              disabled={currentPage === 1}
              className="h-7 w-7 rounded-full"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </Button>

            <div className="flex items-center gap-1">
              {visiblePages.map((page, index) => (
                <div key={index}>
                  {page === "..." ? (
                    <span className="px-1.5 py-1 text-xs text-text-3">...</span>
                  ) : (
                    <Button
                      variant={page === currentPage ? "default" : "outline"}
                      size="icon-sm"
                      onClick={() => onPageChange(page as number)}
                      className="h-7 w-7 rounded-full text-xs tabular-nums"
                    >
                      {page}
                    </Button>
                  )}
                </div>
              ))}
            </div>

            <Button
              variant="outline"
              size="icon-sm"
              onClick={() => onPageChange(currentPage + 1)}
              disabled={currentPage === totalPages}
              className="h-7 w-7 rounded-full"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>

            <Button
              variant="outline"
              size="icon-sm"
              onClick={() => onPageChange(totalPages)}
              disabled={currentPage === totalPages}
              className="hidden h-7 w-7 rounded-full sm:flex"
            >
              <ChevronsRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}

        {/* 快速跳转 */}
        {showQuickJumper && totalPages > 5 && (
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-text-3">跳转</span>
            <Input
              type="number"
              value={jumpPage}
              onChange={e => setJumpPage(e.target.value)}
              onKeyDown={e => {
                if (e.key === "Enter") {
                  handleJumpToPage()
                }
              }}
              placeholder="页码"
              className="h-7 w-14 rounded-full px-2.5 text-center text-xs"
              min={1}
              max={totalPages}
            />
            <Button size="sm" className="h-7 rounded-full px-3 text-xs" onClick={handleJumpToPage} disabled={!jumpPage}>
              确定
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

// 分页Hook，方便在组件中使用
export function usePagination(initialPageSize = 10) {
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(initialPageSize)

  const resetPagination = () => {
    setCurrentPage(1)
  }

  const handlePageSizeChange = (newPageSize: number) => {
    setPageSize(newPageSize)
    setCurrentPage(1) // 改变每页条数时重置到第一页
  }

  return {
    currentPage,
    pageSize,
    setCurrentPage,
    setPageSize,
    handlePageSizeChange,
    resetPagination,
  }
}

// 计算分页数据的工具函数
export function calculatePagination(totalItems: number, currentPage: number, pageSize: number) {
  const totalPages = Math.ceil(totalItems / pageSize)
  const offset = (currentPage - 1) * pageSize
  const hasNextPage = currentPage < totalPages
  const hasPrevPage = currentPage > 1

  return {
    totalPages,
    offset,
    hasNextPage,
    hasPrevPage,
    currentPage: Math.min(currentPage, totalPages), // 确保当前页不超过总页数
  }
}
