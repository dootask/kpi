import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "./globals.css";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { FeedbackProvider } from "@/components/providers/feedback-provider";
import { Toaster } from "@/components/ui/sonner";
import App from "./App";

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <ThemeProvider
        attribute="class"
        defaultTheme="system"
        storageKey="asset_hub_theme"
        enableSystem
        disableTransitionOnChange
      >
        <FeedbackProvider>
          <BrowserRouter basename="/apps/asset-hub">
            <App />
          </BrowserRouter>
          <Toaster position="top-center" />
        </FeedbackProvider>
      </ThemeProvider>
    </StrictMode>,
  );
}
