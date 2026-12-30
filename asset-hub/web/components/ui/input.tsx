import * as React from "react"

import { cn } from "@/lib/utils"
import { fieldBaseClass, fieldSizeClass } from "./controls"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "w-full min-w-0 file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground selection:bg-primary/35",
        fieldBaseClass,
        fieldSizeClass,
        className
      )}
      {...props}
    />
  )
}

export { Input }
