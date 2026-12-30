"use client";

import { forwardRef, useCallback, useImperativeHandle, useState, useTransition } from "react";
import { confirmDialog } from "@/lib/dootask";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { ConsumableCategory } from "@/lib/types/consumable";
import { useAppFeedback } from "@/components/providers/feedback-provider";
import { getApiClient } from "@/lib/http/client";
import { extractApiErrorMessage } from "@/lib/utils/api-error";

export interface ConsumableCategoryTableHandle {
  openCreateDialog: () => void;
}

interface Props {
  initialCategories: ConsumableCategory[];
  locale: string;
}

type FormState = {
  labelZh: string;
  labelEn: string;
  code: string;
  consumableNoPrefix: string;
  description: string;
  unit: string;
};

const DEFAULT_FORM: FormState = {
  labelZh: "",
  labelEn: "",
  code: "",
  consumableNoPrefix: "",
  description: "",
  unit: "",
};

const ConsumableCategoryTable = forwardRef<ConsumableCategoryTableHandle, Props>(function ConsumableCategoryTable(
  { initialCategories, locale }: Props,
  ref,
) {
  const [categories, setCategories] = useState(initialCategories);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ConsumableCategory | null>(null);
  const [formState, setFormState] = useState<FormState>(DEFAULT_FORM);
  const [pending, startTransition] = useTransition();
  const isChinese = locale === "zh";
  const feedback = useAppFeedback();

  const openCreateDialog = useCallback(() => {
    setEditing(null);
    setFormState(DEFAULT_FORM);
    setDialogOpen(true);
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      openCreateDialog,
    }),
    [openCreateDialog],
  );

  const openEditDialog = useCallback((category: ConsumableCategory) => {
    setEditing(category);
    setFormState({
      labelZh: category.labelZh,
      labelEn: category.labelEn,
      code: category.code,
      consumableNoPrefix: category.consumableNoPrefix ?? "",
      description: category.description ?? "",
      unit: category.unit ?? "",
    });
    setDialogOpen(true);
  }, []);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    startTransition(async () => {
      try {
        const client = await getApiClient();
        const payload = {
          labelZh: formState.labelZh.trim(),
          labelEn: formState.labelEn.trim(),
          consumableNoPrefix: formState.consumableNoPrefix.trim() || null,
          description: formState.description.trim() || undefined,
          unit: formState.unit.trim() || undefined,
        };
        const response = await client.request<{ data: ConsumableCategory }>({
          url:
            editing
              ? `/apps/asset-hub/api/consumables/categories/${editing.id}`
            : `/apps/asset-hub/api/consumables/categories`,
          method: editing ? "PUT" : "POST",
          data: editing
            ? payload
            : {
                code: formState.code.trim(),
                ...payload,
              },
        });
        const { data } = response.data;
        setCategories((prev) => {
          if (editing) {
            return prev.map((item) => (item.id === editing.id ? data : item));
          }
          return [data, ...prev];
        });
        setDialogOpen(false);
        setEditing(null);
        feedback.success(
          isChinese
            ? editing
              ? "类别已更新"
              : "类别已创建"
            : editing
              ? "Category updated"
              : "Category created",
        );
      } catch (err) {
        const message = extractApiErrorMessage(
          err,
          isChinese ? "保存失败，请稍后重试。" : "Failed to save category.",
        );
        feedback.error(message, {
          blocking: true,
          title: isChinese ? "保存失败" : "Save failed",
          acknowledgeLabel: isChinese ? "知道了" : "Got it",
        });
      }
    });
  };

  const handleDelete = (category: ConsumableCategory) => {
    startTransition(async () => {
      try {
        const client = await getApiClient();
        await client.delete(
          `/apps/asset-hub/api/consumables/categories/${category.id}`,
        );
        setCategories((prev) => prev.filter((item) => item.id !== category.id));
        feedback.success(isChinese ? "删除成功" : "Deleted successfully");
      } catch (err) {
        const message = extractApiErrorMessage(
          err,
          isChinese ? "删除失败，请稍后重试。" : "Failed to delete category.",
        );
        feedback.error(message, {
          blocking: true,
          title: isChinese ? "删除失败" : "Delete failed",
          acknowledgeLabel: isChinese ? "知道了" : "Got it",
        });
      }
    });
  };

  const renderActions = (category: ConsumableCategory) => (
    <div className="flex items-center justify-end gap-2">
      <Button
        variant="outline"
        size="sm"
        onClick={() => openEditDialog(category)}
      >
        {isChinese ? "编辑" : "Edit"}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="text-danger-text hover:text-danger-text"
        disabled={pending}
        onClick={async () => {
          const ok = await confirmDialog({
            title: isChinese ? "确认删除类别" : "Delete category?",
            content: isChinese
              ? "删除后无法恢复，请确认该类别未被使用。"
              : "This action cannot be undone. Make sure the category is not in use.",
            okText: isChinese ? "确认删除" : "Delete",
            cancelText: isChinese ? "取消" : "Cancel",
            okType: "danger",
          });
          if (ok) handleDelete(category);
        }}
      >
        {isChinese ? "删除" : "Delete"}
      </Button>
    </div>
  );

  return (
    <>
      {categories.length === 0 ? (
        <div className="p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
          {isChinese
            ? "尚未创建任何耗材类别。"
            : "No consumable categories yet. Create one to get started."}
        </div>
      ) : (
        <>
          {/* 手机上是卡片列表，电脑上是表格 */}
          <ul className="space-y-2 md:hidden">
            {categories.map((category) => (
              <li key={category.id} className="rounded-2xl bg-block p-4">
                <div className="flex items-center gap-2">
                  <p className="min-w-0 truncate font-medium">{isChinese ? category.labelZh : category.labelEn}</p>
                  <span className="truncate text-xs text-text-3">{isChinese ? category.labelEn : category.labelZh}</span>
                </div>
                <p className="mt-1 text-xs text-text-3">
                  {category.code}
                  {category.consumableNoPrefix ? ` · ${isChinese ? "前缀" : "Prefix"} ${category.consumableNoPrefix}` : ""}
                  {category.unit ? ` · ${isChinese ? "单位" : "Unit"} ${category.unit}` : ""}
                </p>
                {category.description ? <p className="mt-2 text-sm text-text-2">{category.description}</p> : null}
                <div className="mt-3">{renderActions(category)}</div>
              </li>
            ))}
          </ul>
          <section className="overflow-hidden rounded-2xl bg-block max-md:hidden">
            <Table className="text-sm">
              <TableHeader className="bg-muted/30">
                <TableRow className="text-xs uppercase tracking-wide text-muted-foreground">
                  <TableHead className="px-4 py-3">{isChinese ? "显示名称" : "Display name"}</TableHead>
                  <TableHead className="px-4 py-3">{isChinese ? "编码" : "Code"}</TableHead>
                  <TableHead className="px-4 py-3">{isChinese ? "默认编号前缀" : "No. Prefix"}</TableHead>
                  <TableHead className="px-4 py-3">{isChinese ? "单位" : "Unit"}</TableHead>
                  <TableHead className="px-4 py-3">{isChinese ? "描述" : "Description"}</TableHead>
                  <TableHead className="px-4 py-3 text-right">{isChinese ? "操作" : "Actions"}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {categories.map((category) => (
                <TableRow key={category.id}>
                  <TableCell className="px-4 py-3">
                    <div className="font-medium text-foreground">
                      {isChinese ? category.labelZh : category.labelEn}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {isChinese ? category.labelEn : category.labelZh}
                    </div>
                  </TableCell>
                  <TableCell className="px-4 py-3 text-xs text-muted-foreground">
                    {category.code}
                  </TableCell>
                  <TableCell className="px-4 py-3 text-xs text-muted-foreground">
                    {category.consumableNoPrefix ? category.consumableNoPrefix : "-"}
                  </TableCell>
                  <TableCell className="px-4 py-3 text-xs text-muted-foreground">
                    {category.unit ?? "-"}
                  </TableCell>
                  <TableCell className="px-4 py-3">
                    {category.description ? (
                      <span className="text-sm text-muted-foreground">{category.description}</span>
                    ) : (
                      <span className="text-xs text-muted-foreground">-</span>
                    )}
                  </TableCell>
                  <TableCell className="px-4 py-3 text-right">
                    {renderActions(category)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
        </>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editing
                ? isChinese
                  ? "编辑耗材类别"
                  : "Edit Category"
                : isChinese
                  ? "新增耗材类别"
                  : "New Category"}
            </DialogTitle>
          </DialogHeader>
          <DialogBody>
            <form id="consumable-category-form" className="space-y-4" onSubmit={handleSubmit}>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label
                    htmlFor="consumable-category-label-zh"
                    className="gap-1"
                  >
                    {isChinese ? "中文名称" : "Chinese label"}
                    <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="consumable-category-label-zh"
                    value={formState.labelZh}
                    onChange={(event) =>
                      setFormState((prev) => ({ ...prev, labelZh: event.target.value }))
                    }
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label
                    htmlFor="consumable-category-label-en"
                    className="gap-1"
                  >
                    {isChinese ? "英文名称" : "English label"}
                    <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="consumable-category-label-en"
                    value={formState.labelEn}
                    onChange={(event) =>
                      setFormState((prev) => ({ ...prev, labelEn: event.target.value }))
                    }
                    required
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label
                  htmlFor="consumable-category-code"
                  className="gap-1"
                >
                  {isChinese ? "类别编码" : "Category code"}
                  <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="consumable-category-code"
                  value={formState.code}
                  onChange={(event) =>
                    setFormState((prev) => ({ ...prev, code: event.target.value }))
                  }
                  placeholder={isChinese ? "例如：PrinterSupplies" : "e.g. PrinterSupplies"}
                  required
                  disabled={!!editing}
                />
                {editing && (
                  <p className="text-xs text-muted-foreground">
                    {isChinese ? "类别编码不可修改。" : "Code cannot be changed."}
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="consumable-category-unit">
                  {isChinese ? "默认计量单位" : "Default unit"}
                </Label>
                <Input
                  id="consumable-category-unit"
                  value={formState.unit}
                  onChange={(event) =>
                    setFormState((prev) => ({ ...prev, unit: event.target.value }))
                  }
                  placeholder={isChinese ? "例如：个/箱" : "e.g. pcs / box"}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="consumable-category-no-prefix">
                  {isChinese ? "默认编号前缀" : "Default No. Prefix"}
                </Label>
                <Input
                  id="consumable-category-no-prefix"
                  value={formState.consumableNoPrefix}
                  onChange={(event) =>
                    setFormState((prev) => ({
                      ...prev,
                      consumableNoPrefix: event.target.value.toUpperCase(),
                    }))
                  }
                  placeholder={isChinese ? "例如：OFF" : "e.g. OFF"}
                />
                <p className="text-xs text-muted-foreground">
                  {isChinese
                    ? "设置后新增/导入耗材编号留空，将自动生成如 OFF-000001。"
                    : "When set, leaving consumable number blank will auto-generate like OFF-000001."}
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="consumable-category-description">
                  {isChinese ? "描述" : "Description"}
                </Label>
                <Textarea
                  id="consumable-category-description"
                  rows={3}
                  value={formState.description}
                  onChange={(event) =>
                    setFormState((prev) => ({ ...prev, description: event.target.value }))
                  }
                />
              </div>
            </form>
          </DialogBody>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setDialogOpen(false);
                setEditing(null);
              }}
            >
              {isChinese ? "取消" : "Cancel"}
            </Button>
            <Button type="submit" form="consumable-category-form" disabled={pending}>
              {pending
                ? isChinese
                  ? "保存中..."
                  : "Saving..."
                : editing
                  ? isChinese
                    ? "保存变更"
                    : "Save"
                  : isChinese
                    ? "创建类别"
                    : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
});

export default ConsumableCategoryTable;
