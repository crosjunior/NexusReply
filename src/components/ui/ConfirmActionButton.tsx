"use client";

import { useTransition } from "react";
import { useConfirm } from "@/context/ConfirmContext";

export function ConfirmActionButton({
  action,
  title,
  description,
  confirmLabel = "Excluir",
  cancelLabel = "Cancelar",
  danger = true,
  className,
  buttonTitle,
  ariaLabel,
  children,
}: {
  action: () => Promise<unknown> | void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  className?: string;
  buttonTitle?: string;
  ariaLabel?: string;
  children: React.ReactNode;
}) {
  const confirmDialog = useConfirm();
  const [pending, startTransition] = useTransition();

  async function handleClick() {
    const ok = await confirmDialog({
      title,
      description,
      confirmLabel,
      cancelLabel,
      danger,
    });
    if (!ok) return;
    startTransition(async () => {
      await action();
    });
  }

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => void handleClick()}
      className={className}
      title={buttonTitle}
      aria-label={ariaLabel}
    >
      {children}
    </button>
  );
}
