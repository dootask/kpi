"use client"

import { PageHeader } from "@/components/page-header"
import { useState, useEffect } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { primaryCtaClass } from "@/components/ui/controls"
import { Plus, Edit, Trash2, ClipboardList, Settings, Eye } from "lucide-react"
import { templateApi, itemApi, type KPITemplate, type KPIItem } from "@/lib/api"
import { useAppContext } from "@/lib/app-context"
import { getPeriodLabel, formatScore } from "@/lib/utils"
import { LoadingInline } from "@/components/loading"

const defaultTemplateFormData = {
  name: "",
  description: "",
  period: "monthly",
  is_active: true,
}

const defaultItemFormData = {
  name: "",
  description: "",
  max_score: 0,
  order: 1,
}

export default function TemplatesPage() {
  const { Confirm } = useAppContext()
  const [templates, setTemplates] = useState<KPITemplate[]>([])
  const [selectedTemplate, setSelectedTemplate] = useState<KPITemplate | null>(null)
  const [templateTabValue, setTemplateTabValue] = useState("templates")
  const [items, setItems] = useState<KPIItem[]>([])
  const [loading, setLoading] = useState(true)
  const [templateDialogOpen, setTemplateDialogOpen] = useState(false)
  const [itemDialogOpen, setItemDialogOpen] = useState(false)
  const [editingTemplate, setEditingTemplate] = useState<KPITemplate | null>(null)
  const [editingItem, setEditingItem] = useState<KPIItem | null>(null)
  const [templateFormData, setTemplateFormData] = useState(defaultTemplateFormData)
  const [itemFormData, setItemFormData] = useState(defaultItemFormData)

  const fetchTemplates = async () => {
    try {
      const response = await templateApi.getAll()
      setTemplates(response.data || [])
    } catch (error) {
      console.error("获取模板列表失败:", error)
    }
    setLoading(false)
  }

  const fetchTemplateItems = async (templateId: number) => {
    try {
      const response = await templateApi.getItems(templateId)
      setItems(response.data || [])
    } catch (error) {
      console.error("获取KPI项目失败:", error)
      setItems([])
    }
  }

  useEffect(() => {
    fetchTemplates()
  }, [])

  const handleTemplateSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      if (editingTemplate) {
        await templateApi.update(editingTemplate.id, templateFormData)
      } else {
        await templateApi.create(templateFormData)
      }

      fetchTemplates()
      // 仅关闭抽屉，不在退场动画期间重置标题或表单内容，避免闪动
      setTemplateDialogOpen(false)
    } catch (error) {
      console.error("保存模板失败:", error)
    }
  }

  const handleItemSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedTemplate) return

    try {
      const submitData = {
        ...itemFormData,
        template_id: selectedTemplate.id,
      }

      if (editingItem) {
        await itemApi.update(editingItem.id, submitData)
      } else {
        await itemApi.create(submitData)
      }

      fetchTemplateItems(selectedTemplate.id)
      // 仅关闭抽屉，不在退场动画期间重置标题或表单内容，避免闪动
      setItemDialogOpen(false)
    } catch (error) {
      console.error("保存KPI项目失败:", error)
    }
  }

  const handleDeleteTemplate = async (id: number) => {
    const result = await Confirm({
      title: "删除模板",
      message: "确定要删除这个模板吗？",
      confirmText: "删除",
      okType: "danger",
    })
    if (result) {
      try {
        await templateApi.delete(id)
        fetchTemplates()
        if (selectedTemplate?.id === id) {
          setSelectedTemplate(null)
          setItems([])
        }
      } catch (error) {
        console.error("删除模板失败:", error)
      }
    }
  }

  const handleDeleteItem = async (id: number) => {
    const result = await Confirm({
      title: "删除KPI项目",
      message: "确定要删除这个KPI项目吗？",
      confirmText: "删除",
      okType: "danger",
    })
    if (result) {
      try {
        await itemApi.delete(id)
        if (selectedTemplate) {
          fetchTemplateItems(selectedTemplate.id)
        }
      } catch (error) {
        console.error("删除KPI项目失败:", error)
      }
    }
  }

  const handleSelectTemplate = (template: KPITemplate) => {
    setSelectedTemplate(template)
    fetchTemplateItems(template.id)
    setTemplateTabValue("items")
  }

  const handleEditTemplate = (template: KPITemplate) => {
    setEditingTemplate(template)
    setTemplateFormData({
      name: template.name,
      description: template.description,
      period: template.period,
      is_active: template.is_active,
    })
    setTemplateDialogOpen(true)
  }

  const handleEditItem = (item: KPIItem) => {
    setEditingItem(item)
    setItemFormData({
      name: item.name,
      description: item.description,
      max_score: item.max_score,
      order: item.order,
    })
    setItemDialogOpen(true)
  }

  return (
    <div className="space-y-3.5 pb-6">
      <PageHeader>
        <button
          type="button"
          onClick={() => {
            setEditingTemplate(null)
            setTemplateFormData(defaultTemplateFormData)
            setTemplateDialogOpen(true)
          }}
          className={primaryCtaClass}
        >
          <Plus className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden sm:inline">创建模板</span>
          <span className="sm:hidden">新建</span>
        </button>
      </PageHeader>

      {/* 创建/编辑模板右侧抽屉 */}
      <Sheet open={templateDialogOpen} onOpenChange={setTemplateDialogOpen}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>{editingTemplate ? "编辑模板" : "创建模板"}</SheetTitle>
          </SheetHeader>
          <SheetBody>
            <form id="template-form" onSubmit={handleTemplateSubmit} className="space-y-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="name" className="text-xs font-medium text-text-2">模板名称 *</Label>
                <Input
                  id="name"
                  value={templateFormData.name}
                  onChange={e => setTemplateFormData({ ...templateFormData, name: e.target.value })}
                  required
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="description" className="text-xs font-medium text-text-2">模板描述</Label>
                <Textarea
                  id="description"
                  value={templateFormData.description}
                  onChange={e => setTemplateFormData({ ...templateFormData, description: e.target.value })}
                  rows={3}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="period" className="text-xs font-medium text-text-2">考核周期</Label>
                <Select
                  value={templateFormData.period}
                  onValueChange={value => setTemplateFormData({ ...templateFormData, period: value })}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="选择考核周期" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="monthly">月度</SelectItem>
                    <SelectItem value="quarterly">季度</SelectItem>
                    <SelectItem value="yearly">年度</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </form>
          </SheetBody>
          <SheetFooter>
            <Button type="button" variant="outline" className="rounded-full" onClick={() => setTemplateDialogOpen(false)}>
              取消
            </Button>
            <Button type="submit" form="template-form" className="rounded-full">
              {editingTemplate ? "保存修改" : "创建模板"}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      {/* 添加/编辑KPI项目右侧抽屉 */}
      <Sheet open={itemDialogOpen} onOpenChange={setItemDialogOpen}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>{editingItem ? "编辑KPI项目" : "添加KPI项目"}</SheetTitle>
          </SheetHeader>
          <SheetBody>
            <form id="template-item-form" onSubmit={handleItemSubmit} className="space-y-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="item-name" className="text-xs font-medium text-text-2">项目名称 *</Label>
                <Input
                  id="item-name"
                  value={itemFormData.name}
                  onChange={e => setItemFormData({ ...itemFormData, name: e.target.value })}
                  required
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="item-description" className="text-xs font-medium text-text-2">项目描述</Label>
                <Textarea
                  id="item-description"
                  value={itemFormData.description}
                  className="max-h-80"
                  rows={4}
                  maxLength={800}
                  onChange={e => setItemFormData({ ...itemFormData, description: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="max-score" className="text-xs font-medium text-text-2">满分 *</Label>
                  <Input
                    id="max-score"
                    type="number"
                    value={itemFormData.max_score}
                    className="tabular-nums"
                    onChange={e =>
                      e.target.value !== "" &&
                      setItemFormData({ ...itemFormData, max_score: parseInt(e.target.value) })
                    }
                    required
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="order" className="text-xs font-medium text-text-2">排序 *</Label>
                  <Input
                    id="order"
                    type="number"
                    value={itemFormData.order}
                    className="tabular-nums"
                    onChange={e =>
                      e.target.value !== "" &&
                      setItemFormData({ ...itemFormData, order: parseInt(e.target.value) })
                    }
                    required
                  />
                </div>
              </div>
              <div className="space-y-1 rounded-xl bg-[var(--fill)] p-3 text-xs text-text-2">
                <p>1、如果满分小于 0，则评分输入应在「满分 ~ 0」之间；</p>
                <p>2、如果满分大于 0，则评分输入应在「0 ~ 满分」之间；</p>
                <p>3、如果满分等于 0，则可输入任意分数。</p>
              </div>
            </form>
          </SheetBody>
          <SheetFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setItemDialogOpen(false)}
              className="rounded-full"
            >
              取消
            </Button>
            <Button type="submit" form="template-item-form" className="rounded-full">
              {editingItem ? "保存修改" : "添加项目"}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      <Tabs className="w-full" value={templateTabValue} onValueChange={setTemplateTabValue}>
        <TabsList className="max-w-full overflow-x-auto">
          <TabsTrigger value="templates">模板列表</TabsTrigger>
          {selectedTemplate && (
            <TabsTrigger value="items">KPI项目 ({selectedTemplate.name})</TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="templates">
          <Card className="overflow-hidden pb-0">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ClipboardList className="h-4 w-4 text-[var(--primary-text)]" />
                模板列表
              </CardTitle>
            </CardHeader>
            <CardContent className="px-0">
              {loading ? (
                <LoadingInline className="py-10" message="加载中..." />
              ) : templates.length === 0 ? (
                <div className="py-12 text-center text-xs text-text-3">暂无模板数据</div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>模板名称</TableHead>
                      <TableHead>描述</TableHead>
                      <TableHead>考核周期</TableHead>
                      <TableHead>创建时间</TableHead>
                      <TableHead className="text-right">操作</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {templates.map(template => (
                      <TableRow key={template.id}>
                        <TableCell className="font-medium text-foreground">{template.name}</TableCell>
                        <TableCell className="text-text-2">{template.description || "-"}</TableCell>
                        <TableCell>
                          <Badge variant="secondary">{getPeriodLabel(template.period)}</Badge>
                        </TableCell>
                        <TableCell className="text-xs text-text-2 tabular-nums">
                          {new Date(template.created_at).toLocaleDateString()}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              variant="outline"
                              size="icon-sm"
                              onClick={() => handleSelectTemplate(template)}
                              aria-label="查看指标"
                            >
                              <Eye className="size-3.5" />
                            </Button>
                            <Button
                              variant="outline"
                              size="icon-sm"
                              onClick={() => handleEditTemplate(template)}
                              aria-label="编辑模板"
                            >
                              <Edit className="size-3.5" />
                            </Button>
                            <Button
                              variant="outline"
                              size="icon-sm"
                              onClick={() => handleDeleteTemplate(template.id)}
                              aria-label="删除模板"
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
        </TabsContent>

        <TabsContent value="items">
          {selectedTemplate && (
            <Card className="overflow-hidden pb-0">
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <CardTitle className="flex items-center gap-2">
                    <Settings className="h-4 w-4 text-[var(--primary-text)]" />
                    KPI项目配置
                  </CardTitle>
                  <Button
                    size="sm"
                    className="rounded-full"
                    onClick={() => {
                      setEditingItem(null)
                      setItemFormData(defaultItemFormData)
                      setItemDialogOpen(true)
                    }}
                  >
                    <Plus className="size-3.5" />
                    添加项目
                  </Button>
                </div>
              </CardHeader>

              <CardContent className="px-0">
                <div className="mx-5 mb-4 grid grid-cols-1 gap-3 rounded-xl bg-[var(--fill)] p-3.5 sm:grid-cols-3">
                  <div>
                    <div className="text-xs text-text-3">当前模板</div>
                    <div className="mt-0.5 text-sm font-semibold text-foreground">{selectedTemplate.name}</div>
                  </div>
                  <div>
                    <div className="text-xs text-text-3">总项目数</div>
                    <div className="mt-0.5 text-sm font-semibold text-foreground tabular-nums">{items.length} 项</div>
                  </div>
                  <div>
                    <div className="text-xs text-text-3">总分</div>
                    <div className="mt-0.5 text-sm font-semibold text-[var(--primary-text)] tabular-nums">
                      {formatScore(items.reduce((sum, item) => sum + item.max_score, 0))} 分
                    </div>
                  </div>
                </div>

                {items.length === 0 ? (
                  <div className="py-12 text-center text-xs text-text-3">暂无KPI项目，请点击&quot;添加项目&quot;创建</div>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>排序</TableHead>
                        <TableHead>项目名称</TableHead>
                        <TableHead>描述</TableHead>
                        <TableHead>满分</TableHead>
                        <TableHead className="text-right">操作</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {items.map(item => (
                        <TableRow key={item.id}>
                          <TableCell>
                            <Badge variant="secondary" className="h-[20px] min-w-[20px] px-1.5 py-0 leading-none tabular-nums">
                              <span>{item.order}</span>
                            </Badge>
                          </TableCell>
                          <TableCell className="font-medium text-foreground">{item.name}</TableCell>
                          <TableCell className="min-w-40 whitespace-normal">
                            <pre className="line-clamp-5 whitespace-pre-wrap break-words font-sans text-xs text-text-2">
                              {item.description}
                            </pre>
                          </TableCell>
                          <TableCell>
                            <Badge variant="default" className="tabular-nums">
                              {formatScore(item.max_score)}分
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <Button variant="outline" size="icon-sm" onClick={() => handleEditItem(item)} aria-label="编辑">
                                <Edit className="size-3.5" />
                              </Button>
                              <Button variant="outline" size="icon-sm" onClick={() => handleDeleteItem(item.id)} aria-label="删除">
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
          )}
        </TabsContent>
      </Tabs>
    </div>
  )
}
