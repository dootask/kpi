import * as React from "react";
import { ThemeProvider as CompatThemeProvider } from "@/lib/compat/theme";

export function ThemeProvider({
  children,
  ...props
}: React.ComponentProps<typeof CompatThemeProvider>) {
  return <CompatThemeProvider {...props}>{children}</CompatThemeProvider>;
}
