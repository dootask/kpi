import { cn } from '#/lib/utils.ts'

function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      className={cn('animate-bone rounded-md bg-fill', className)}
      {...props}
    />
  )
}

export { Skeleton }
