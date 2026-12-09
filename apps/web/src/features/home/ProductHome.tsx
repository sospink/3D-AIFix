import { useCallback, useEffect, useRef, useState } from 'react';

/** Preserve the complete original Kin OS document, scroll choreography and WebGL realm. */
export function ProductHome({ onNavigate }: { onNavigate: (url: string) => void }) {
  const [loaded, setLoaded] = useState(false);
  const cleanup = useRef<(() => void) | null>(null);
  const navigate = useRef(onNavigate); navigate.current = onNavigate;
  const connect = useCallback((frame: HTMLIFrameElement) => {
    setLoaded(true);
    cleanup.current?.();
    const doc = frame.contentDocument;
    if (!doc) return;
    const click = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target as Element | null;
      const link = target?.closest<HTMLAnchorElement>('a[target="_top"]');
      if (!link) return;
      const url = new URL(link.href);
      if (url.origin !== window.location.origin || url.pathname !== '/' || !url.searchParams.has('page')) return;
      event.preventDefault();
      navigate.current(url.pathname + url.search);
    };
    doc.addEventListener('click', click);
    cleanup.current = () => doc.removeEventListener('click', click);
  }, []);
  useEffect(() => () => cleanup.current?.(), []);
  return <main aria-label="RE:FORM 产品首页" style={{ position: 'fixed', inset: 0, background: '#141617' }}>
    <iframe src="/kin-os/index.html" title="RE:FORM · 三维数字修复"
      onLoad={event => connect(event.currentTarget)}
      sandbox="allow-scripts allow-same-origin allow-top-navigation-by-user-activation"
      style={{ display: 'block', width: '100%', height: '100%', border: 0, opacity: loaded ? 1 : 0, transition: 'opacity 220ms cubic-bezier(.23,1,.32,1)' }} />
  </main>;
}
