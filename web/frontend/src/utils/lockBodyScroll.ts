// Nested overlays share a lock so closing one cannot leave the page locked,
// or unlock it while another overlay is still open.
const locks = new Set<symbol>();
let previousOverflow = '';
export function lockBodyScroll() {
  const lease = Symbol('scroll-lock');
  if (locks.size === 0) previousOverflow = document.body.style.overflow;
  locks.add(lease);
  document.body.style.overflow = 'hidden';
  return () => {
    if (!locks.delete(lease)) return;
    if (locks.size === 0) document.body.style.overflow = previousOverflow;
  };
}
