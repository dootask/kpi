import * as React from 'react'

import { cn } from '#/lib/utils.ts'
import { fieldBaseClass } from './controls'

function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'flex field-sizing-content min-h-20 w-full px-3 py-2',
        fieldBaseClass,
        className,
      )}
      {...props}
    />
  )
}

export { Textarea }
