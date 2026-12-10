import React, { createContext, useContext, useEffect, useState } from 'react';
import { trackingRoute } from '@/lib/tracking-route';
export const ServerPath = createContext('/');
export function basePath() {
  if (typeof document === 'undefined') return '';
  const manifest = document.querySelector<HTMLLinkElement>(
    'link[rel="manifest"]',
  );
  return manifest
    ? new URL('.', manifest.href).pathname.replace(/\/$/, '')
    : '';
}
export function navigate(href: string) {
  history.pushState({}, '', basePath() + href);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo(0, 0);
  document.getElementById('main')?.focus({ preventScroll: true });
}
export function usePathname() {
  const initial = useContext(ServerPath);
  const clientPath = () => {
    if (trackingRoute(window.location.pathname)) return '/track-order';
    const hash = window.location.hash.replace(/^#/, '');
    const raw = hash.startsWith('/')
      ? hash
      : window.location.pathname.replace(basePath(), '');
    return raw.replace(/\/index\.html$/, '').replace(/\/$/, '') || '/';
  };
  const [path, setPath] = useState(() => {
    if (typeof window !== 'undefined') {
      return clientPath();
    }
    return initial;
  });
  useEffect(() => {
    const update = () => setPath(clientPath());
    update();
    window.addEventListener('popstate', update);
    window.addEventListener('hashchange', update);
    return () => {
      window.removeEventListener('popstate', update);
      window.removeEventListener('hashchange', update);
    };
  }, []);
  return path;
}
export default function Link({
  href,
  onClick,
  children,
  ...rest
}: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const useHash =
    typeof window !== 'undefined' &&
    window.location.hash.startsWith('#/') &&
    !href.startsWith('/track-order/');
  return (
    <a
      href={
        useHash && href.startsWith('/')
          ? `${basePath()}/#${href}`
          : basePath() + href
      }
      {...rest}
      onClick={(e) => {
        onClick?.(e);
        if (
          e.defaultPrevented ||
          e.button !== 0 ||
          e.metaKey ||
          e.ctrlKey ||
          e.shiftKey ||
          e.altKey ||
          rest.target ||
          !href.startsWith('/')
        )
          return;
        e.preventDefault();
        if (useHash) {
          window.location.hash = href;
          return;
        }
        navigate(href);
      }}
    >
      {children}
    </a>
  );
}
