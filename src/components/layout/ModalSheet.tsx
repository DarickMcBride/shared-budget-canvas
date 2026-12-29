import { type ReactNode, useEffect, useRef } from 'react';

interface Props {
  titleId: string;
  className: string;
  onClose: () => void;
  children: ReactNode;
  busy?: boolean;
}

export function ModalSheet({ titleId, className, onClose, busy = false, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const restore = document.activeElement;
    dialog?.showModal();
    const viewport = window.visualViewport;
    function fitViewport() {
      if (!dialog || !viewport) return;
      dialog.style.height = `${viewport.height}px`;
      dialog.style.top = `${viewport.offsetTop}px`;
      dialog.style.setProperty('--sheet-visible-height', `${Math.max(120, viewport.height - 12)}px`);
    }
    fitViewport();
    viewport?.addEventListener('resize', fitViewport);
    viewport?.addEventListener('scroll', fitViewport);
    return () => {
      viewport?.removeEventListener('resize', fitViewport);
      viewport?.removeEventListener('scroll', fitViewport);
      dialog?.close();
      if (restore instanceof HTMLElement && restore.isConnected) restore.focus();
    };
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={titleId} className="sheet-dialog"
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div className={className}>{children}</div>
    </dialog>
  );
}
