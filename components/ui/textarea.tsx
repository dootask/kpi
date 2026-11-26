import * as React from "react"

import { cn } from "@/lib/utils"
import { fieldBaseClass } from "./controls"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-16 w-full px-2.5 py-1.5 pointer-coarse:px-3 pointer-coarse:py-2",
        fieldBaseClass,
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
