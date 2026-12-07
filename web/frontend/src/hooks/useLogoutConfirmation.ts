import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { logout } from '../api/auth.api.ts';

export function useLogoutConfirmation() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const returnFocus = useRef<HTMLElement | null>(null);
  function request(opener?: HTMLElement | null) {
    if (inFlight.current) return;
    returnFocus.current = opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setOpen(true);
  }
  function cancel() { if (!inFlight.current) setOpen(false); }
  async function confirm() {
    if (inFlight.current) return;
    inFlight.current = true; setPending(true);
    try { await logout(); } catch { /* The API always removes local credentials, including on network failure. */ }
    navigate('/login', { replace: true });
  }
  return { open, pending, returnFocus, request, cancel, confirm };
}
