import { useEffect, useRef } from 'react';
import type { RefObject, KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { LogOut } from 'lucide-react';
import { lockBodyScroll } from '../utils/lockBodyScroll.ts';

interface Props {
  open: boolean;
  pending: boolean;
  returnFocus: RefObject<HTMLElement | null>;
  cancel: () => void;
  confirm: () => Promise<void>;
}

export function LogoutConfirmation({ open, pending, returnFocus, cancel, confirm }: Props) {
  const cancelButton = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    const root = document.getElementById('root');
    const previousInert = root?.inert ?? false;
    const unlockScroll = lockBodyScroll();
    const target = returnFocus.current;
    if (root) root.inert = true;
    cancelButton.current?.focus();
    return () => {
      if (root) root.inert = previousInert;
      unlockScroll();
      requestAnimationFrame(() => {
        if (target?.isConnected && !target.closest('[inert]')) target.focus();
        else document.querySelector<HTMLElement>('[aria-label="Abrir menú administrativo"], [aria-label="Abrir menú"]')?.focus();
      });
    };
  }, [open, returnFocus]);
  if (!open) return null;
  function keyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (!pending) cancel(); }
    if (event.key !== 'Tab') return;
    const buttons = dialog.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])');
    if (!buttons?.length) { event.preventDefault(); return; }
    const first = buttons[0], last = buttons[buttons.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
  return createPortal(<div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/60 p-4" onClick={event => { if (event.target === event.currentTarget && !pending) cancel(); }}>
    <section ref={dialog} role="dialog" aria-modal="true" aria-labelledby="logout-confirmation-title" aria-describedby="logout-confirmation-description" aria-busy={pending} onKeyDown={keyDown}
      className="w-full max-w-md space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
      <div className="flex items-center gap-3"><span className="rounded-xl bg-[var(--brand-wine-50)] p-3 text-[var(--brand-wine)]"><LogOut size={22} aria-hidden="true" /></span>
        <h2 id="logout-confirmation-title" className="text-xl font-bold">¿Cerrar sesión?</h2></div>
      <p id="logout-confirmation-description" className="text-sm leading-relaxed text-slate-600">Vas a salir de tu cuenta. Para volver a acceder tendrás que iniciar sesión nuevamente.</p>
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <button ref={cancelButton} type="button" disabled={pending} onClick={cancel} className="action-button">Cancelar</button>
        <button type="button" disabled={pending} onClick={() => void confirm()} className="action-button border-transparent bg-[var(--brand-wine)] text-white hover:bg-[var(--brand-wine-800)]">{pending ? 'Cerrando sesión...' : 'Sí, cerrar sesión'}</button>
      </div>
    </section>
  </div>, document.body);
}
