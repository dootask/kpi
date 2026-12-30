"use client";

import { useRouter } from "@/lib/compat/navigation";
import { useState } from "react";
import { Calendar as CalendarIcon, Pencil } from "lucide-react";
import {
  ASSET_STATUSES,
  type Asset,
  type AssetStatus,
  getAssetStatusLabel,
} from "@/lib/types/asset";
import type { AssetCategory } from "@/lib/types/asset-category";
import type { Company } from "@/lib/types/system";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useAppFeedback } from "@/components/providers/feedback-provider";
import { getApiClient } from "@/lib/http/client";
import { extractApiErrorMessage } from "@/lib/utils/api-error";
import { enUS, zhCN } from "react-day-picker/locale";
import { coerceMoneyToCents, formatCentsToMoney } from "@/lib/utils/money";

type Props = {
  asset: Asset;
  locale?: string;
  categories: AssetCategory[];
  companies: Company[];
};

function parseYmdDate(value: string): Date | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
    return undefined;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(date.getTime())) return undefined;
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return undefined;
  }
  return date;
}

type FormState = {
  assetNo: string;
  name: string;
  specModel: string;
  category: string;
  status: AssetStatus;
  companyCode: string;
  owner: string;
  location: string;
  purchaseDate: string;
  expiresAt: string;
  note: string;
  purchasePrice: string;
};

export default function EditAssetDialog({ asset, locale = "en", categories, companies }: Props) {
  const isChinese = locale === "zh";
  const categoryOptions = categories.map((category) => ({
    id: category.id,
    code: category.code,
    label: isChinese ? category.labelZh : category.labelEn,
    fallbackLabel: isChinese ? category.labelEn : category.labelZh,
  }));

  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [purchaseDateOpen, setPurchaseDateOpen] = useState(false);
  const [purchaseMonth, setPurchaseMonth] = useState<Date | undefined>(undefined);
  const [expiresDateOpen, setExpiresDateOpen] = useState(false);
  const [expiresMonth, setExpiresMonth] = useState<Date | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);
  const [formState, setFormState] = useState<FormState>({
    assetNo: asset.assetNo ?? "",
    name: asset.name,
    specModel: asset.specModel ?? "",
    category: asset.category,
    status: asset.status,
    companyCode: asset.companyCode ?? companies[0]?.code ?? "",
    owner: asset.owner,
    location: asset.location,
    purchaseDate: asset.purchaseDate,
    expiresAt: asset.expiresAt ?? "",
    note: asset.note ?? "",
    purchasePrice: formatCentsToMoney(asset.purchasePriceCents),
  });
  const feedback = useAppFeedback();

  const currentCategory = categoryOptions.find(
    (entry) => entry.code === formState.category,
  );
  const companyOptions = companies.map((company) => ({
    id: company.id,
    code: company.code,
    label: company.name,
  }));
  const currentCompany =
    companyOptions.find((entry) => entry.code === formState.companyCode) ??
    (formState.companyCode
      ? [
          {
            id: "unknown-company",
            code: formState.companyCode,
            label: formState.companyCode,
          },
        ]
      : [])[0];
  const selectCompanyOptions =
    currentCompany && !companyOptions.some((entry) => entry.code === currentCompany.code)
      ? [...companyOptions, currentCompany]
      : companyOptions;
  const selectOptions =
    currentCategory || !formState.category
      ? categoryOptions
      : [
          ...categoryOptions,
          {
            id: "unknown",
            code: formState.category,
            label: formState.category,
            fallbackLabel: "",
          },
        ];

  const handleChange = <K extends keyof FormState>(
    field: K,
    value: FormState[K],
  ) => {
    setFormState((prev) => ({ ...prev, [field]: value }));
  };

  const purchaseDateValue = parseYmdDate(formState.purchaseDate);
  const expiresDateValue = parseYmdDate(formState.expiresAt);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);

    try {
      const rawPurchasePrice = formState.purchasePrice.trim();
      const purchasePriceCents = coerceMoneyToCents(rawPurchasePrice);
      if (rawPurchasePrice && purchasePriceCents === null) {
        feedback.error(
          isChinese ? "采购价格格式不正确" : "Invalid purchase price",
          {
            blocking: true,
            title: isChinese ? "更新失败" : "Update failed",
            acknowledgeLabel: isChinese ? "知道了" : "Got it",
          },
        );
        return;
      }

      const payload = {
        assetNo: formState.assetNo,
        name: formState.name,
        specModel: formState.specModel,
        category: formState.category,
        status: formState.status,
        companyCode: formState.companyCode,
        owner: formState.owner,
        location: formState.location,
        purchaseDate: formState.purchaseDate,
        expiresAt: formState.expiresAt,
        note: formState.note,
        purchasePriceCents,
        purchaseCurrency: asset.purchaseCurrency ?? "CNY",
      };
      const client = await getApiClient();
      await client.put(`/apps/asset-hub/api/assets/${asset.id}`, payload);

      setOpen(false);
      router.refresh();
      feedback.success(isChinese ? "资产已更新" : "Asset updated");
    } catch (err) {
      const message = extractApiErrorMessage(
        err,
        isChinese ? "更新失败，请稍后重试。" : "Failed to update asset.",
      );
      feedback.error(message, {
        blocking: true,
        title: isChinese ? "更新失败" : "Update failed",
        acknowledgeLabel: isChinese ? "知道了" : "Got it",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => setOpen(next)}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Pencil className="mr-2 h-3.5 w-3.5" />
          {isChinese ? "编辑信息" : "Edit Info"}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isChinese ? "编辑资产信息" : "Edit Asset"}</DialogTitle>
          <DialogDescription>
            {isChinese
              ? "更新资产的基础资料，保存后立即生效。"
              : "Update the asset details. Changes take effect immediately."}
          </DialogDescription>
        </DialogHeader>

        <DialogBody>
          <form id="edit-asset-form" className="space-y-4" onSubmit={handleSubmit}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label
                  htmlFor="edit-asset-name"
                  className="gap-1"
                >
                  {isChinese ? "资产名称" : "Asset Name"}
                  <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="edit-asset-name"
                  required
                  value={formState.name}
                  onChange={(event) => handleChange("name", event.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-asset-no">
                  {isChinese ? "资产编号" : "Asset No."}
                </Label>
                <Input
                  id="edit-asset-no"
                  value={formState.assetNo}
                  onChange={(event) => handleChange("assetNo", event.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-asset-spec-model">
                  {isChinese ? "规格型号" : "Spec / Model"}
                </Label>
                <Input
                  id="edit-asset-spec-model"
                  value={formState.specModel}
                  onChange={(event) => handleChange("specModel", event.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label
                  htmlFor="edit-asset-company"
                  className="gap-1"
                >
                  {isChinese ? "所属公司" : "Company"}
                  <span className="text-destructive">*</span>
                </Label>
                <Select
                  value={formState.companyCode}
                  onValueChange={(value) => handleChange("companyCode", value)}
                  disabled={selectCompanyOptions.length === 0}
                >
                  <SelectTrigger id="edit-asset-company" className="w-full">
                    <SelectValue
                      placeholder={
                        selectCompanyOptions.length === 0
                          ? isChinese
                            ? "暂无公司"
                            : "No companies"
                          : undefined
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {selectCompanyOptions.length === 0 ? (
                      <SelectItem value="" disabled>
                        {isChinese ? "无可用公司" : "No companies available"}
                      </SelectItem>
                    ) : (
                      selectCompanyOptions.map((company) => (
                        <SelectItem key={company.id} value={company.code}>
                          {company.label}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label
                  htmlFor="edit-asset-category"
                  className="gap-1"
                >
                  {isChinese ? "资产类别" : "Category"}
                  <span className="text-destructive">*</span>
                </Label>
                <Select
                  value={formState.category}
                  onValueChange={(value) => handleChange("category", value)}
                  disabled={selectOptions.length === 0}
                >
                  <SelectTrigger id="edit-asset-category" className="w-full">
                    <SelectValue
                      placeholder={
                        selectOptions.length === 0
                          ? isChinese
                            ? "暂无类别"
                            : "No categories"
                          : undefined
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {selectOptions.length === 0 ? (
                      <SelectItem value="" disabled>
                        {isChinese ? "无可用类别" : "No categories available"}
                      </SelectItem>
                    ) : (
                      selectOptions.map((category) => (
                        <SelectItem key={category.id} value={category.code}>
                          <span className="font-medium">{category.label}</span>
                          {category.fallbackLabel && (
                            <span className="ml-1 text-xs text-muted-foreground">
                              {category.fallbackLabel}
                            </span>
                          )}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label
                  htmlFor="edit-asset-status"
                  className="gap-1"
                >
                  {isChinese ? "资产状态" : "Status"}
                  <span className="text-destructive">*</span>
                </Label>
                <Select
                  value={formState.status}
                  onValueChange={(value) => handleChange("status", value as AssetStatus)}
                >
                  <SelectTrigger id="edit-asset-status" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ASSET_STATUSES.map((status) => (
                      <SelectItem key={status} value={status}>
                        {getAssetStatusLabel(status, locale)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label
                  htmlFor="edit-asset-owner"
                  className="gap-1"
                >
                  {isChinese ? "使用人 / 部门" : "Owner / Dept"}
                  <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="edit-asset-owner"
                  required
                  value={formState.owner}
                  onChange={(event) => handleChange("owner", event.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label
                  htmlFor="edit-asset-location"
                  className="gap-1"
                >
                  {isChinese ? "存放位置" : "Location"}
                  <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="edit-asset-location"
                  required
                  value={formState.location}
                  onChange={(event) => handleChange("location", event.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-asset-purchase-date">
                  {isChinese ? "购入日期" : "Purchase Date"}
                </Label>
                <div className="relative">
                  <Input
                    id="edit-asset-purchase-date"
                    value={formState.purchaseDate}
                    placeholder="YYYY-MM-DD"
                    className="bg-background pr-10"
                    onChange={(event) => {
                      const nextValue = event.target.value;
                      handleChange("purchaseDate", nextValue);
                      const parsed = parseYmdDate(nextValue);
                      if (parsed) {
                        setPurchaseMonth(parsed);
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "ArrowDown") {
                        event.preventDefault();
                        setPurchaseDateOpen(true);
                      }
                    }}
                  />
                  <Popover open={purchaseDateOpen} onOpenChange={setPurchaseDateOpen}>
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        className="absolute top-1/2 right-2 size-6 -translate-y-1/2"
                      >
                        <CalendarIcon className="size-3.5" />
                        <span className="sr-only">
                          {isChinese ? "选择日期" : "Select date"}
                        </span>
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent
                      className="w-auto overflow-hidden p-0"
                      align="end"
                      alignOffset={-8}
                      sideOffset={10}
                    >
                      <Calendar
                        mode="single"
                        selected={purchaseDateValue}
                        locale={isChinese ? zhCN : enUS}
                        captionLayout="dropdown"
                        month={purchaseMonth ?? purchaseDateValue}
                        onMonthChange={setPurchaseMonth}
                        weekStartsOn={0}
                        startMonth={new Date(new Date().getFullYear() - 5, 0)}
                        endMonth={new Date(new Date().getFullYear() + 5, 11)}
                        onSelect={(date: Date | undefined) => {
                          if (!date) return;
                          handleChange("purchaseDate", date.toISOString().slice(0, 10));
                          setPurchaseMonth(date);
                          setPurchaseDateOpen(false);
                        }}
                      />
                    </PopoverContent>
                  </Popover>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-asset-purchase-price">
                  {isChinese ? "采购价格" : "Purchase Price"}
                </Label>
                <Input
                  id="edit-asset-purchase-price"
                  type="text"
                  inputMode="decimal"
                  value={formState.purchasePrice}
                  placeholder={isChinese ? "例如：18999.00" : "e.g. 18999.00"}
                  onChange={(event) =>
                    handleChange("purchasePrice", event.target.value)
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-asset-expires-at">
                  {isChinese ? "过期时间" : "Expires At"}
                </Label>
                <div className="relative">
                  <Input
                    id="edit-asset-expires-at"
                    value={formState.expiresAt}
                    placeholder="YYYY-MM-DD"
                    className="bg-background pr-10"
                    onChange={(event) => {
                      const nextValue = event.target.value;
                      handleChange("expiresAt", nextValue);
                      if (!nextValue.trim()) {
                        return;
                      }
                      const parsed = parseYmdDate(nextValue);
                      if (parsed) {
                        setExpiresMonth(parsed);
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "ArrowDown") {
                        event.preventDefault();
                        setExpiresDateOpen(true);
                      }
                    }}
                  />
                  <Popover open={expiresDateOpen} onOpenChange={setExpiresDateOpen}>
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        className="absolute top-1/2 right-2 size-6 -translate-y-1/2"
                      >
                        <CalendarIcon className="size-3.5" />
                        <span className="sr-only">
                          {isChinese ? "选择日期" : "Select date"}
                        </span>
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent
                      className="w-auto overflow-hidden p-0"
                      align="end"
                      alignOffset={-8}
                      sideOffset={10}
                    >
                      <Calendar
                        mode="single"
                        selected={expiresDateValue}
                        locale={isChinese ? zhCN : enUS}
                        captionLayout="dropdown"
                        month={expiresMonth ?? expiresDateValue ?? undefined}
                        onMonthChange={setExpiresMonth}
                        weekStartsOn={0}
                        startMonth={new Date(new Date().getFullYear() - 10, 0)}
                        endMonth={new Date(new Date().getFullYear() + 20, 11)}
                        onSelect={(date: Date | undefined) => {
                          if (!date) return;
                          handleChange("expiresAt", date.toISOString().slice(0, 10));
                          setExpiresMonth(date);
                          setExpiresDateOpen(false);
                        }}
                      />
                    </PopoverContent>
                  </Popover>
                </div>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="edit-asset-note">
                  {isChinese ? "备注" : "Note"}
                </Label>
                <Textarea
                  id="edit-asset-note"
                  value={formState.note}
                  rows={4}
                  placeholder={isChinese ? "可填写补充信息" : "Optional notes..."}
                  onChange={(event) => handleChange("note", event.target.value)}
                />
              </div>
            </div>

          </form>
        </DialogBody>

        <DialogFooter className="pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setOpen(false)}
            disabled={submitting}
          >
            {isChinese ? "取消" : "Cancel"}
          </Button>
          <Button
            type="submit"
            form="edit-asset-form"
            disabled={submitting}
          >
            {submitting
              ? isChinese
                ? "保存中..."
                : "Saving..."
              : isChinese
                ? "保存变更"
                : "Save Changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
