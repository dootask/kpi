import * as React from 'react'
import { cva } from 'class-variance-authority'
import type { VariantProps } from 'class-variance-authority'
import { Slot } from 'radix-ui'

import { cn } from '#/lib/utils.ts'

const buttonVariants = cva(
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl text-[13px] font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          'bg-[var(--brand)] text-white hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)]',
        destructive:
          'bg-[var(--danger)] text-white hover:bg-[var(--danger-hover)]',
        'soft-destructive':
          'bg-[var(--danger-soft)] text-[var(--danger-text)] hover:bg-[var(--danger)] hover:text-white',
        outline:
          'bg-[var(--fill-button)] text-foreground hover:bg-[var(--fill-button-hover)]',
        secondary:
          'bg-[var(--fill-button)] text-foreground hover:bg-[var(--fill-button-hover)]',
        ghost:
          'text-foreground hover:bg-[var(--fill-hover)] hover:text-foreground',
        link: 'text-link underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-9 px-4 has-[>svg]:px-3.5 md:h-8 pointer-coarse:h-10',
        xs: "h-6 gap-1 rounded-lg px-2 text-xs has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: 'h-8 gap-1.5 rounded-xl px-3 text-xs has-[>svg]:px-2.5 md:h-7 pointer-coarse:h-9',
        lg: 'h-10 rounded-xl px-5 text-sm has-[>svg]:px-4',
        icon: 'size-9 md:size-8 pointer-coarse:size-10',
        'icon-xs': "size-6 rounded-lg [&_svg:not([class*='size-'])]:size-3",
        'icon-sm': 'size-8 rounded-lg md:size-7 pointer-coarse:size-9',
        'icon-lg': 'size-10 rounded-xl',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

function Button({
  className,
  variant = 'default',
  size = 'default',
  asChild = false,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : 'button'

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
