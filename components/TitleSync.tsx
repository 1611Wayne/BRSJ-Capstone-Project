'use client';
// Names the browser tab after the page (lib/pageTitle.ts). Most pages run in the browser, so they cannot each export
// their own title.
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { pageTitle } from '@/lib/pageTitle';

export function TitleSync() {
  const pathname = usePathname();
  useEffect(() => { document.title = pageTitle(pathname); }, [pathname]);
  return null;
}
