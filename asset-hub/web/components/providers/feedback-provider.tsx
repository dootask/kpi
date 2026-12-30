"use client";

import type { ReactNode } from "react";
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { ExternalToast } from "sonner";
import AppAlertDialog from "@/components/common/AppAlertDialog";
import { hostAlertDialog, hostConfirmDialog, hostToast } from "@/lib/dootask";

type AlertDialogAction = {
  label: string;
  onClick?: () => void;
  loading?: boolean;
};

type FeedbackDialogState = {
  open: boolean;
  title?: string;
  description?: string;
  variant?: "error" | "warning" | "info";
  primaryAction?: AlertDialogAction;
  secondaryAction?: AlertDialogAction;
  acknowledgeLabel?: string;
  onClose?: () => void;
};

type BlockingOptions = {
  blocking?: boolean;
  title?: string;
  description?: string;
  variant?: "error" | "warning" | "info";
  acknowledgeLabel?: string;
  primaryAction?: AlertDialogAction;
  secondaryAction?: AlertDialogAction;
  onClose?: () => void;
  toastOptions?: ExternalToast;
};

type AppFeedbackContextValue = {
  success: (message: string, options?: ExternalToast) => void;
  info: (message: string, options?: ExternalToast) => void;
  warning: (message: string, options?: ExternalToast) => void;
  error: (message: string, options?: BlockingOptions) => void;
};

const FeedbackContext = createContext<AppFeedbackContextValue | null>(null);

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [dialogState, setDialogState] = useState<FeedbackDialogState>({
    open: false,
  });

  const closeDialog = useCallback(() => {
    setDialogState((prev) => {
      prev.onClose?.();
      return { ...prev, open: false };
    });
  }, []);

  const showBlockingDialog = useCallback(
    (message: string, options?: BlockingOptions) => {
      const variant = options?.variant ?? "error";
      const title =
        options?.title ??
        (variant === "warning"
          ? "Warning"
          : variant === "info"
            ? "Notice"
            : "Error");
      const content = options?.description ?? message;
      const fallback = () => {
        setDialogState({
          open: true,
          title: options?.title,
          description: content,
          variant,
          primaryAction: options?.primaryAction,
          secondaryAction: options?.secondaryAction,
          acknowledgeLabel: options?.acknowledgeLabel,
          onClose: options?.onClose,
        });
      };

      if (options?.secondaryAction) {
        void hostConfirmDialog({
          title,
          content,
          okText: options.primaryAction?.label ?? options.acknowledgeLabel,
          cancelText: options.secondaryAction.label,
          okType: variant === "error" ? "danger" : variant === "warning" ? "warning" : "primary",
        }).then((confirmed) => {
          if (confirmed === null) {
            fallback();
            return;
          }
          if (confirmed) {
            options.primaryAction?.onClick?.();
          } else {
            options.secondaryAction?.onClick?.();
          }
          options.onClose?.();
        });
        return;
      }

      void hostAlertDialog(variant, {
        title,
        content,
        okText: options?.primaryAction?.label ?? options?.acknowledgeLabel,
      }).then((handled) => {
        if (!handled) {
          fallback();
          return;
        }
        options?.primaryAction?.onClick?.();
        options?.onClose?.();
      });
    },
    [],
  );

  const success = useCallback(
    (message: string, options?: ExternalToast) => hostToast.success(message, options),
    [],
  );
  const info = useCallback(
    (message: string, options?: ExternalToast) => hostToast.info(message, options),
    [],
  );
  const warning = useCallback(
    (message: string, options?: ExternalToast) => hostToast.warning(message, options),
    [],
  );
  const error = useCallback(
    (message: string, options?: BlockingOptions) => {
      if (options?.blocking) {
        showBlockingDialog(message, options);
        return;
      }
      hostToast.error(message, options?.toastOptions);
    },
    [showBlockingDialog],
  );

  const value = useMemo(
    () => ({
      success,
      info,
      warning,
      error,
    }),
    [success, info, warning, error],
  );

  const primaryAction = dialogState.primaryAction ?? {
    label: dialogState.acknowledgeLabel ?? "OK",
    onClick: closeDialog,
  };

  return (
    <FeedbackContext.Provider value={value}>
      {children}
      <AppAlertDialog
        open={dialogState.open}
        onOpenChange={(open) => {
          if (!open) {
            closeDialog();
            return;
          }
          setDialogState((prev) => ({ ...prev, open: true }));
        }}
        title={
          dialogState.title ??
          (dialogState.variant === "warning"
            ? "Warning"
            : dialogState.variant === "info"
              ? "Notice"
              : "Error")
        }
        description={dialogState.description}
        variant={dialogState.variant ?? "error"}
        primaryAction={{
          ...primaryAction,
          onClick: () => {
            primaryAction.onClick?.();
            closeDialog();
          },
        }}
        secondaryAction={
          dialogState.secondaryAction
            ? {
                ...dialogState.secondaryAction,
                onClick: () => {
                  dialogState.secondaryAction?.onClick?.();
                  closeDialog();
                },
              }
            : undefined
        }
      />
    </FeedbackContext.Provider>
  );
}

export function useAppFeedback(): AppFeedbackContextValue {
  const ctx = useContext(FeedbackContext);
  if (!ctx) {
    throw new Error("useAppFeedback must be used within a FeedbackProvider");
  }
  return ctx;
}
