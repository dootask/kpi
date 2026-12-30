"use client";

import { useMemo, useState } from "react";
import { Calendar as CalendarIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { fieldBaseClass, fieldSizeClass } from "@/components/ui/controls";
import { cn } from "@/lib/utils";
import { enUS, zhCN } from "react-day-picker/locale";

interface Props {
  name: string;
  label: string;
  locale: string;
  defaultValue?: string;
}

export default function FilterDatePicker({
  name,
  label,
  locale,
  defaultValue,
}: Props) {
  const initialDate = useMemo(() => {
    if (!defaultValue) return undefined;
    const parsed = new Date(defaultValue);
    return Number.isNaN(parsed.getTime()) ? undefined : parsed;
  }, [defaultValue]);

  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<Date | undefined>(initialDate);

  const formattedValue = value?.toISOString().slice(0, 10) ?? "";
  const placeholder = locale === "zh" ? "选择日期" : "Pick a date";
  const clearLabel = locale === "zh" ? "清除" : "Clear";

  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <span className="font-medium text-muted-foreground">{label}</span>
      <input
        type="hidden"
        name={name}
        value={formattedValue}
        disabled={!value}
        readOnly
      />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            data-empty={!value}
            className={cn(
              fieldBaseClass,
              fieldSizeClass,
              "flex w-full items-center gap-2 text-left",
              !value && "text-text-4",
            )}
          >
            <CalendarIcon className="size-4 text-text-3" />
            {value
              ? value.toLocaleDateString(locale === "zh" ? "zh-CN" : "en-US", {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                })
              : placeholder}
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-auto rounded-2xl p-0" align="start">
          <Calendar
            mode="single"
            selected={value}
            onSelect={(nextDate) => {
              setValue(nextDate);
              setOpen(false);
            }}
            locale={locale === "zh" ? zhCN : enUS}
            captionLayout="dropdown"
            weekStartsOn={0}
            startMonth={new Date(new Date().getFullYear() - 5, 0)}
            endMonth={new Date(new Date().getFullYear() + 5, 11)}
          />
          {value && (
            <div className="px-3 pb-2 text-right">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setValue(undefined);
                  setOpen(false);
                }}
              >
                {clearLabel}
              </Button>
            </div>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}


