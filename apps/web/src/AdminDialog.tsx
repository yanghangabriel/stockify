import { useLayoutEffect, useRef, type ReactNode } from "react";

type AdminDialogProps = {
  titleId: string;
  descriptionId?: string;
  confirm?: boolean;
  className?: string;
  onDismiss: () => void;
  children: ReactNode;
};

export function AdminDialog({ titleId, descriptionId, confirm, className = "modal", onDismiss, children }: AdminDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    const initial = confirm ? ".secondary-button" : "input:not([disabled]), select:not([disabled]), textarea:not([disabled])";
    dialog.querySelector<HTMLElement>(initial)?.focus({ preventScroll: true });
    return () => dialog.close();
  }, [confirm]);

  return <dialog ref={ref} className="modal-overlay" aria-labelledby={titleId}
    role={confirm ? "alertdialog" : "dialog"} aria-describedby={descriptionId}
    onCancel={(event) => { event.preventDefault(); onDismiss(); }}
    onClick={(event) => { if (event.target === event.currentTarget) onDismiss(); }}>
    <div className={className}>{children}</div>
  </dialog>;
}
