import type { Metadata } from 'next';
import './globals.css';
import { PortalProvider } from '@/components/PortalProvider';
import { Suspense } from 'react';
import { TitleSync } from '@/components/TitleSync';
import { IdleSignOut } from '@/components/IdleSignOut';

export const metadata: Metadata = {
  title: 'Barangay San Jose Clearance Portal',
  description: 'Apply for, track and verify Barangay San Jose clearances online.',
  icons: {
    icon: { url: '/barangaylogo.png', type: 'image/png' },
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body><TitleSync/><PortalProvider><IdleSignOut/><Suspense fallback={<p className="p-8">Loading portal…</p>}>{children}</Suspense></PortalProvider></body>
    </html>
  );
}
