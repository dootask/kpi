"use client";

import { useMemo, useState, useTransition } from "react";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { ReportView, ReportExecutionResult } from "@/lib/types/report";
import { APPROVAL_TYPES } from "@/lib/types/approval";
import { ASSET_STATUSES } from "@/lib/types/asset";
import { useAppFeedback } from "@/components/providers/feedback-provider";
import { getApiClient } from "@/lib/http/client";
import { extractApiErrorMessage } from "@/lib/utils/api-error";

interface CustomReportsClientProps {
  locale: string;
  initialViews: ReportView[];
}

const ASSET_FIELDS = [
  { key: "id", labelZh: "资产 ID", labelEn: "Asset ID" },
  { key: "name", labelZh: "名称", labelEn: "Name" },
  { key: "category", labelZh: "类别", labelEn: "Category" },
  { key: "status", labelZh: "状态", labelEn: "Status" },
  { key: "owner", labelZh: "使用人", labelEn: "Owner" },
  { key: "location", labelZh: "位置", labelEn: "Location" },
  { key: "purchaseDate", labelZh: "购入日期", labelEn: "Purchase Date" },
];

const APPROVAL_FIELDS = [
  { key: "id", labelZh: "审批 ID", labelEn: "Approval ID" },
  { key: "title", labelZh: "标题", labelEn: "Title" },
  { key: "type", labelZh: "类型", labelEn: "Type" },
  { key: "status", labelZh: "状态", labelEn: "Status" },
  { key: "applicantName", labelZh: "申请人", labelEn: "Applicant" },
  { key: "approverName", labelZh: "审批人", labelEn: "Approver" },
  { key: "updatedAt", labelZh: "更新时间", labelEn: "Updated At" },
];

type FormState = {
  id?: string;
  name: string;
  dataSource: "assets" | "approvals";
  fields: string[];
  filters: Record<string, unknown>;
};

const DEFAULT_FORM: FormState = {
  name: "",
  dataSource: "assets",
  fields: ["id", "name", "category", "status"],
  filters: {},
};

export default function CustomReportsClient({
  locale,
  initialViews,
}: CustomReportsClientProps) {
  const isChinese = locale === "zh";
  const [views, setViews] = useState(initialViews);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [formState, setFormState] = useState<FormState>(DEFAULT_FORM);
  const [pending, startTransition] = useTransition();
  const [previewResult, setPreviewResult] = useState<ReportExecutionResult | null>(null);
  const [previewName, setPreviewName] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const feedback = useAppFeedback();

  const fieldsForSource = formState.dataSource === "assets" ? ASSET_FIELDS : APPROVAL_FIELDS;

  const openCreateDialog = () => {
    setFormState(DEFAULT_FORM);
    setDialogOpen(true);
  };

  const openEditDialog = (view: ReportView) => {
    setFormState({
      id: view.id,
      name: view.name,
      dataSource: view.dataSource,
      fields: view.fields,
      filters: view.filters ?? {},
    });
    setDialogOpen(true);
  };

  const handleFieldToggle = (key: string) => {
    setFormState((prev) => {
      const nextFields = prev.fields.includes(key)
        ? prev.fields.filter((field) => field !== key)
        : [...prev.fields, key];
      return { ...prev, fields: nextFields };
    });
  };

  const handleFilterChange = (key: string, value: unknown) => {
    setFormState((prev) => ({
      ...prev,
      filters: {
        ...prev.filters,
        [key]: value,
      },
    }));
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    startTransition(async () => {
      try {
        if (!formState.name.trim()) {
          throw new Error(
            isChinese ? "请输入报表名称。" : "Please enter a report name.",
          );
        }
        if (formState.fields.length === 0) {
          throw new Error(
            isChinese ? "至少选择一个字段。" : "Please select at least one field.",
          );
        }
        const endpoint = formState.id
          ? `/apps/asset-hub/api/system/report-views/${formState.id}`
          : `/apps/asset-hub/api/system/report-views`;
        const client = await getApiClient();
        const response = await client.request<{ data: ReportView; message?: string }>({
          url: endpoint,
          method: formState.id ? "PUT" : "POST",
          data: {
            name: formState.name.trim(),
            dataSource: formState.dataSource,
            fields: formState.fields,
            filters: formState.filters,
          },
        });
        const { data } = response.data;
        setViews((prev) => {
          const updated = formState.id
            ? prev.map((view) => (view.id === data.id ? data : view))
            : [data, ...prev];
          return updated;
        });
        setDialogOpen(false);
        setFormState(DEFAULT_FORM);
        feedback.success(
          isChinese
            ? formState.id
              ? "报表视图已更新"
              : "报表视图已创建"
            : formState.id
              ? "Report view updated"
              : "Report view created",
        );
      } catch (err) {
        const message = extractApiErrorMessage(
          err,
          isChinese ? "保存失败，请稍后重试。" : "Failed to save report view.",
        );
        feedback.error(message, {
          blocking: true,
          title: isChinese ? "保存失败" : "Save failed",
          acknowledgeLabel: isChinese ? "知道了" : "Got it",
        });
      }
    });
  };

  const handleDelete = (view: ReportView) => {
    startTransition(async () => {
      try {
        const client = await getApiClient();
        await client.delete(
          `/apps/asset-hub/api/system/report-views/${view.id}`,
        );
        setViews((prev) => prev.filter((item) => item.id !== view.id));
        feedback.success(isChinese ? "删除成功" : "Deleted successfully");
      } catch (err) {
        const message = extractApiErrorMessage(
          err,
          isChinese ? "删除失败，请稍后重试。" : "Failed to delete report view.",
        );
        feedback.error(message, {
          blocking: true,
          title: isChinese ? "删除失败" : "Delete failed",
          acknowledgeLabel: isChinese ? "知道了" : "Got it",
        });
      }
    });
  };

  const runPreview = async (view: ReportView) => {
    setPreviewLoading(true);
    setPreviewResult(null);
    setPreviewError(null);
    setPreviewName(view.name);
    try {
      const client = await getApiClient();
      const response = await client.get<{ data: ReportExecutionResult }>(
        `/apps/asset-hub/api/system/report-views/${view.id}/run`,
      );
      setPreviewResult(response.data.data);
    } catch (err) {
      setPreviewError(
        extractApiErrorMessage(
          err,
          isChinese ? "预览失败，请稍后再试。" : "Preview failed. Please try again.",
        ),
      );
    } finally {
      setPreviewLoading(false);
    }
  };

  const filterControls = useMemo(() => {
    if (formState.dataSource === "assets") {
      return (
        <>
          <div className="space-y-1.5">
            <Label>{isChinese ? "状态筛选" : "Status Filter"}</Label>
            <div className="grid grid-cols-2 gap-2">
              {ASSET_STATUSES.map((status) => (
                <label key={status} className="flex items-center gap-2 px-3 py-2 text-sm rounded-2xl bg-block">
                  <Checkbox
                    checked={Array.isArray(formState.filters.status)
                      ? formState.filters.status.includes(status)
                      : false}
                    onCheckedChange={(checked) => {
                      const current = Array.isArray(formState.filters.status)
                        ? [...(formState.filters.status as string[])]
                        : [];
                      const next = checked
                        ? [...current, status]
                        : current.filter((entry) => entry !== status);
                      handleFilterChange("status", next);
                    }}
                  />
                  <span>
                    {isChinese
                      ? status === "in-use"
                        ? "使用中"
                        : status === "idle"
                          ? "闲置"
                          : status === "maintenance"
                            ? "维护中"
                            : "已退役"
                      : status}
                  </span>
                </label>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>{isChinese ? "类别关键词" : "Category Filter"}</Label>
            <Input
              value={(formState.filters.category as string) ?? ""}
              onChange={(event) =>
                handleFilterChange("category", event.target.value)
              }
              placeholder={isChinese ? "例如：Laptop" : "e.g. Laptop"}
            />
          </div>
          <div className="space-y-1.5">
            <Label>{isChinese ? "关键词搜索" : "Keyword"}</Label>
            <Input
              value={(formState.filters.search as string) ?? ""}
              onChange={(event) =>
                handleFilterChange("search", event.target.value)
              }
              placeholder={isChinese ? "名称、位置..." : "Name, location..."}
            />
          </div>
        </>
      );
    }

    return (
      <>
        <div className="space-y-1.5">
          <Label>{isChinese ? "状态筛选" : "Status Filter"}</Label>
          <div className="grid grid-cols-2 gap-2">
            {["pending", "approved", "rejected", "cancelled"].map((status) => (
              <label key={status} className="flex items-center gap-2 px-3 py-2 text-sm rounded-2xl bg-block">
                <Checkbox
                  checked={Array.isArray(formState.filters.status)
                    ? formState.filters.status.includes(status)
                    : false}
                  onCheckedChange={(checked) => {
                    const current = Array.isArray(formState.filters.status)
                      ? [...(formState.filters.status as string[])]
                      : [];
                    const next = checked
                      ? [...current, status]
                      : current.filter((entry) => entry !== status);
                    handleFilterChange("status", next);
                  }}
                />
                <span>{status}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="space-y-1.5">
          <Label>{isChinese ? "审批类型" : "Approval Type"}</Label>
          <div className="grid grid-cols-2 gap-2">
            {APPROVAL_TYPES.map((type) => (
              <label key={type.value} className="flex items-center gap-2 px-3 py-2 text-sm rounded-2xl bg-block">
                <Checkbox
                  checked={Array.isArray(formState.filters.type)
                    ? formState.filters.type.includes(type.value)
                    : false}
                  onCheckedChange={(checked) => {
                    const current = Array.isArray(formState.filters.type)
                      ? [...(formState.filters.type as string[])]
                      : [];
                    const next = checked
                      ? [...current, type.value]
                      : current.filter((entry) => entry !== type.value);
                    handleFilterChange("type", next);
                  }}
                />
                <span>{isChinese ? type.labelZh : type.labelEn}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="space-y-1.5">
          <Label>{isChinese ? "申请人 ID" : "Applicant ID"}</Label>
          <Input
            value={(formState.filters.applicantId as string) ?? ""}
            onChange={(event) =>
              handleFilterChange("applicantId", event.target.value)
            }
          />
        </div>
        <div className="space-y-1.5">
          <Label>{isChinese ? "审批人 ID" : "Approver ID"}</Label>
          <Input
            value={(formState.filters.approverId as string) ?? ""}
            onChange={(event) =>
              handleFilterChange("approverId", event.target.value)
            }
          />
        </div>
      </>
    );
  }, [formState.dataSource, formState.filters, isChinese]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-lg font-semibold">
            {isChinese ? "自定义报表视图" : "Custom Report Views"}
          </h2>
          <p className="text-sm text-muted-foreground">
            {isChinese
              ? "保存常用的资产或审批报表视图，并随时预览导出。"
              : "Save frequently used asset or approval reports and preview them on demand."}
          </p>
        </div>
        <Button onClick={openCreateDialog}>
          {isChinese ? "新增报表" : "New Report"}
        </Button>
      </div>

      {views.length === 0 ? (
        <div className="p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
          {isChinese
            ? "尚未创建任何自定义报表。"
            : "No custom report views yet. Create one to get started."}
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {views.map((view) => (
            <div key={view.id} className="flex flex-col gap-3 p-4 rounded-2xl bg-block">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm text-muted-foreground uppercase">
                    {view.dataSource}
                  </p>
                  <h3 className="text-lg font-semibold">{view.name}</h3>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => runPreview(view)}
                    disabled={previewLoading && previewName === view.name}
                  >
                    {isChinese ? "预览" : "Preview"}
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => openEditDialog(view)}>
                    {isChinese ? "编辑" : "Edit"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive"
                    onClick={() => handleDelete(view)}
                    disabled={pending}
                  >
                    {isChinese ? "删除" : "Delete"}
                  </Button>
                </div>
              </div>
              <div className="p-3 text-xs text-muted-foreground rounded-xl bg-fill">
                <p>
                  {isChinese ? "字段：" : "Fields:"} {view.fields.join(", ")}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {formState.id
                ? isChinese
                  ? "编辑报表视图"
                  : "Edit Report View"
                : isChinese
                  ? "新增报表视图"
                  : "New Report View"}
            </DialogTitle>
          </DialogHeader>
          <DialogBody>
            <form id="custom-report-form" className="space-y-4" onSubmit={handleSubmit}>
              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="gap-1">
                    {isChinese ? "名称" : "Name"}
                    <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    value={formState.name}
                    onChange={(event) =>
                      setFormState((prev) => ({ ...prev, name: event.target.value }))
                    }
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>{isChinese ? "数据源" : "Data Source"}</Label>
                  <Select
                    value={formState.dataSource}
                    onValueChange={(value) =>
                      setFormState((prev) => ({
                        ...prev,
                        dataSource: value as FormState["dataSource"],
                        fields:
                          value === "assets"
                            ? ["id", "name", "category", "status"]
                            : ["id", "title", "status", "updatedAt"],
                        filters: {},
                      }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="assets">
                        {isChinese ? "资产" : "Assets"}
                      </SelectItem>
                      <SelectItem value="approvals">
                        {isChinese ? "审批" : "Approvals"}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-2">
                <Label>{isChinese ? "字段" : "Fields"}</Label>
                <div className="grid gap-2 md:grid-cols-2">
                  {fieldsForSource.map((field) => (
                    <label
                      key={field.key}
                      className="flex items-center gap-2 px-3 py-2 text-sm rounded-2xl bg-block"
                    >
                      <Checkbox
                        checked={formState.fields.includes(field.key)}
                        onCheckedChange={() => handleFieldToggle(field.key)}
                      />
                      <span>{isChinese ? field.labelZh : field.labelEn}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label>{isChinese ? "筛选条件" : "Filters"}</Label>
                <div className="grid gap-3 md:grid-cols-2">{filterControls}</div>
              </div>
            </form>
          </DialogBody>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setDialogOpen(false);
                setFormState(DEFAULT_FORM);
              }}
            >
              {isChinese ? "取消" : "Cancel"}
            </Button>
            <Button type="submit" form="custom-report-form" disabled={pending}>
              {pending
                ? isChinese
                  ? "保存中..."
                  : "Saving..."
                : formState.id
                  ? isChinese
                    ? "保存变更"
                    : "Save"
                  : isChinese
                    ? "创建报表"
                    : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {previewName && (
        <Dialog open={!!previewName} onOpenChange={(open) => !open && setPreviewName(null)}>
          <DialogContent className="sm:max-w-4xl">
            <DialogHeader>
              <DialogTitle>
                {isChinese ? "报表预览：" : "Preview:"} {previewName}
              </DialogTitle>
            </DialogHeader>
            <DialogBody className="space-y-3">
              {previewLoading && (
                <p className="text-sm text-muted-foreground">
                  {isChinese ? "正在生成预览..." : "Generating preview..."}
                </p>
              )}
              {previewError && (
                <p className="text-sm text-destructive">{previewError}</p>
              )}
              {previewResult && !previewLoading && (
                <ScrollArea className="max-h-[420px]">
                  <Table className="text-sm">
                    <TableHeader className="bg-muted/30">
                      <TableRow>
                        {previewResult.columns.map((column) => (
                          <TableHead key={column} className="px-3 py-2">
                            {column}
                          </TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {previewResult.rows.map((row, index) => (
                        <TableRow key={`${previewName}-${index}`}>
                          {previewResult.columns.map((column) => (
                            <TableCell key={`${column}-${index}`} className="px-3 py-2">
                              {String(row[column] ?? "-")}
                            </TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </ScrollArea>
              )}
            </DialogBody>
            <DialogFooter>
              <Button onClick={() => setPreviewName(null)}>
                {isChinese ? "关闭" : "Close"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
