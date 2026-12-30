import { Fragment, useRef, useState } from 'react'
import { MoreHorizontal } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useIsDesktop } from '#/hooks/use-media-query'
import { useT } from '#/lib/i18n'
import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { Drawer, DrawerContent, DrawerTitle } from '#/components/ui/drawer'

export type MoreAction = readonly [
  icon: LucideIcon,
  label: string,
  run: () => void,
]
export type MoreGroup = readonly [
  title: string,
  actions: ReadonlyArray<MoreAction>,
]

/**
 * 「更多」操作：电脑上是分组下拉菜单，手机上是底部抽屉 + 宫格。
 * mobileExtra：电脑上已经摆在外面、手机上收进来的那一项，排在抽屉最前面。
 */
export function MoreActions({
  groups,
  mobileExtra,
  className,
}: {
  groups: ReadonlyArray<MoreGroup>
  mobileExtra?: MoreAction
  className?: string
}) {
  const { t } = useT()
  const isDesktop = useIsDesktop()
  const [open, setOpen] = useState(false)
  /** 抽屉收起动画结束后再打开对应弹窗，免得两个弹层叠在一起 */
  const pending = useRef<(() => void) | null>(null)

  const trigger = (
    <Button
      variant="outline"
      className={cn('rounded-full max-md:w-9 max-md:px-0', className)}
      aria-label={t('index.more')}
      onClick={isDesktop ? undefined : () => setOpen(true)}
    >
      <MoreHorizontal className="size-4" />
      <span className="max-md:hidden">{t('index.more')}</span>
    </Button>
  )

  if (isDesktop) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          {groups.map(([title, actions], i) => (
            <Fragment key={title}>
              {i > 0 && <DropdownMenuSeparator />}
              <DropdownMenuLabel className="text-xs font-normal text-text-3">
                {title}
              </DropdownMenuLabel>
              {actions.map(([Icon, label, run]) => (
                <DropdownMenuItem key={label} onSelect={run}>
                  <Icon /> {label}
                </DropdownMenuItem>
              ))}
            </Fragment>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }

  const sheetGroups: ReadonlyArray<MoreGroup> = mobileExtra
    ? [[t('index.groupFrequent'), [mobileExtra]], ...groups]
    : groups

  return (
    <>
      {trigger}
      <Drawer
        open={open}
        onOpenChange={setOpen}
        onAnimationEnd={(isOpen) => {
          if (isOpen || !pending.current) return
          const run = pending.current
          pending.current = null
          run()
        }}
      >
        <DrawerContent>
          <DrawerTitle className="sr-only">{t('index.more')}</DrawerTitle>
          <div className="overflow-y-auto px-3 pt-2 pb-4">
            {sheetGroups.map(([title, actions]) => (
              <section key={title}>
                <h3 className="px-1 pt-2 pb-1.5 text-xs text-text-3">
                  {title}
                </h3>
                <div className="grid grid-cols-4 gap-1">
                  {actions.map(([Icon, label, run]) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => {
                        pending.current = run
                        setOpen(false)
                      }}
                      className="flex flex-col items-center gap-1.5 rounded-xl px-1 py-2 text-xs text-text-2 transition-colors outline-none hover:bg-fill-hover focus-visible:ring-2 focus-visible:ring-ring/50 active:bg-fill-pressed"
                    >
                      <span className="flex size-11 items-center justify-center rounded-2xl bg-[var(--block)] text-foreground">
                        <Icon className="size-5" />
                      </span>
                      <span className="w-full truncate text-center">
                        {label}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </DrawerContent>
      </Drawer>
    </>
  )
}
