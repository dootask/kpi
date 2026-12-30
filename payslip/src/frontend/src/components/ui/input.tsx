import * as React from 'react'

import { cn } from '#/lib/utils.ts'
import { fieldBaseClass, fieldHeightClass } from './controls'

// 若调用方已显式覆写左/右内边距（如搜索框 pl-8），则不追加对应方向的
// pointer-coarse:pl-3 / pr-3，避免触屏下变体规则反向盖掉调用方的内边距。
const LEFT_PAD_RE = /^!?(?:p|px|pl|ps)-/
const RIGHT_PAD_RE = /^!?(?:p|px|pr|pe)-/

function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  const tokens = className ? className.trim().split(/\s+/) : []
  const hasLeftPad = tokens.some((t) => LEFT_PAD_RE.test(t))
  const hasRightPad = tokens.some((t) => RIGHT_PAD_RE.test(t))

  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'w-full min-w-0 file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground selection:bg-primary/35',
        fieldBaseClass,
        fieldHeightClass,
        'px-3',
        !hasLeftPad && 'pointer-coarse:pl-3',
        !hasRightPad && 'pointer-coarse:pr-3',
        className,
      )}
      {...props}
    />
  )
}

export { Input }
