"use client"

import { useEffect, useState } from "react"
import { selectUsers } from "@dootask/tools"
import { ChevronsUpDown, Loader2, UserPlus, X } from "lucide-react"
import { departmentApi, userApi, type Department, type Person } from "@/lib/api"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command"
import { CommandInputExpand } from "@/components/ui/command.expand"
import { useAppContext } from "@/lib/app-context"
import { cn, getErrorMessage } from "@/lib/utils"
import { toast } from "@/lib/dootask"

// 按选中顺序补齐资料：已有的直接用，缺的去后端取
async function resolvePeople(ids: number[], known: Person[]) {
  const byId = new Map(known.map(person => [person.id, person]))
  const missing = ids.filter(id => !byId.has(id))
  if (missing.length > 0) {
    ;(await userApi.getByIds(missing)).data.forEach(person => byId.set(person.id, person))
  }
  return ids.map(id => byId.get(id)).filter((person): person is Person => !!person)
}

interface MemberPickerProps {
  value: Person[]
  onChange: (people: Person[]) => void
  /** 不能选的人 */
  disabled?: number[]
  /** 传了就显示「按部门添加」 */
  departments?: Department[]
  title: string
  placeholder: string
}

// 多选成员：用 DooTask 选人弹窗；按部门添加会把部门成员勾上，再在弹窗里去掉不要的
export function MemberPicker({ value, onChange, disabled = [], departments, title, placeholder }: MemberPickerProps) {
  const [busy, setBusy] = useState(false)

  const pick = async (selected: number[], known: Person[]) => {
    let ids: number[]
    try {
      ids = (await selectUsers({ selected, disabled, title })).users
    } catch {
      return // 关掉了选择器
    }
    setBusy(true)
    try {
      onChange(await resolvePeople(ids, known))
    } catch (error) {
      toast.error(getErrorMessage(error, "读取成员资料失败"))
    } finally {
      setBusy(false)
    }
  }

  const addDepartment = async (departmentId: string) => {
    setBusy(true)
    let members: Person[]
    try {
      members = (await departmentApi.getMembers(parseInt(departmentId))).data || []
    } catch (error) {
      toast.error(getErrorMessage(error, "读取部门成员失败"))
      return
    } finally {
      setBusy(false)
    }
    const ids = new Set(value.map(person => person.id))
    members.forEach(member => !disabled.includes(member.id) && ids.add(member.id))
    await pick([...ids], [...value, ...members])
  }

  return (
    <div className="flex flex-col gap-2">
      {value.length > 0 ? (
        <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
          {value.map(person => (
            <Badge key={person.id} variant="secondary" className="h-6 gap-1 pr-1">
              {person.name}
              <button
                type="button"
                aria-label={`移除${person.name}`}
                className="rounded-sm p-0.5 hover:bg-fill-hover"
                onClick={() => onChange(value.filter(item => item.id !== person.id))}
              >
                <X className="size-3" />
              </button>
            </Badge>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{placeholder}</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() =>
            pick(
              value.map(person => person.id),
              value
            )
          }
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <UserPlus className="size-4" />}
          选择成员
        </Button>
        {departments && departments.length > 0 && (
          <Select value="" onValueChange={addDepartment} disabled={busy}>
            <SelectTrigger size="sm" className="w-auto">
              <SelectValue placeholder="按部门添加" />
            </SelectTrigger>
            <SelectContent>
              {departments.map(department => (
                <SelectItem key={department.id} value={department.id.toString()}>
                  {department.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {value.length > 0 && (
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => onChange([])}>
            清空
          </Button>
        )}
      </div>
    </div>
  )
}

const ALL = "all"
const DEPARTMENT_PREFIX = "department:"

interface EvaluationScopeFilterProps {
  /** all、department:<部门ID>、<用户ID> */
  value: string
  onValueChange: (value: string) => void
  /** 只列这些部门（团队视图） */
  departmentIds?: number[]
  className?: string
}

// 考核列表按部门或按人筛选
export function EvaluationScopeFilter({ value, onValueChange, departmentIds, className }: EvaluationScopeFilterProps) {
  const { isTouch } = useAppContext()
  const [open, setOpen] = useState(false)
  const [departments, setDepartments] = useState<Department[]>([])
  const [person, setPerson] = useState<Person | null>(null)

  useEffect(() => {
    departmentApi
      .getAll()
      .then(response => setDepartments(response.data || []))
      .catch(error => console.error("获取部门失败:", error))
  }, [])

  const visible = departmentIds ? departments.filter(department => departmentIds.includes(department.id)) : departments
  const label =
    value === ALL
      ? "全部员工"
      : value.startsWith(DEPARTMENT_PREFIX)
        ? departments.find(department => `${DEPARTMENT_PREFIX}${department.id}` === value)?.name
        : person?.id.toString() === value
          ? person.name
          : undefined

  const pickPerson = async () => {
    setOpen(false)
    let ids: number[]
    try {
      ids = (await selectUsers({ max: 1, title: "按员工筛选", includeDisabled: true })).users
    } catch {
      return
    }
    if (ids.length === 0) return
    try {
      const [picked] = await resolvePeople(ids, [])
      if (!picked) return
      setPerson(picked)
      onValueChange(picked.id.toString())
    } catch (error) {
      toast.error(getErrorMessage(error, "读取成员资料失败"))
    }
  }

  const choose = (next: string) => {
    onValueChange(next)
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={cn(
            "h-9 justify-between rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-foreground hover:bg-[var(--fill-hover)] md:h-8",
            className
          )}
        >
          <span className="truncate">{label ?? "员工筛选"}</span>
          <ChevronsUpDown className="size-3.5 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 rounded-2xl p-0" onOpenAutoFocus={event => isTouch && event.preventDefault()}>
        <Command>
          <CommandInputExpand placeholder="搜索部门" className="h-9" />
          <CommandList>
            <CommandEmpty>未找到匹配的部门</CommandEmpty>
            <CommandGroup>
              <CommandItem value={`${ALL} 全部员工`} onSelect={() => choose(ALL)}>
                全部员工
              </CommandItem>
              <CommandItem value="person 按员工筛选 选择员工" onSelect={pickPerson}>
                {person && person.id.toString() === value ? `员工：${person.name}` : "选择员工…"}
              </CommandItem>
            </CommandGroup>
            {visible.length > 0 && (
              <>
                <CommandSeparator />
                <CommandGroup heading="按部门">
                  {visible.map(department => {
                    const id = `${DEPARTMENT_PREFIX}${department.id}`
                    return (
                      <CommandItem
                        key={department.id}
                        value={`${id} ${department.name}`}
                        onSelect={() => choose(id)}
                        className={value === id ? "bg-accent" : ""}
                      >
                        {department.name}
                      </CommandItem>
                    )
                  })}
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
