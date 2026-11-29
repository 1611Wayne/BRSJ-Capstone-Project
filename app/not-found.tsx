import Link from 'next/link';
import { BarangayLogo } from '@/components/BarangayLogo';

export default function NotFound() {
  return <main className="min-h-screen flex items-center justify-center bg-page-bg px-5">
    <div className="content-card p-8 max-w-[420px] w-full text-center">
      <BarangayLogo size={44} className="mx-auto mb-4"/>
      <h1 className="text-[22px] font-bold text-brand-ink">Page not found</h1>
      <p className="text-sm text-slate-600 mt-3">The address may be mistyped, or the page has moved.</p>
      <Link href="/" className="primary-btn mt-6 inline-flex justify-center">Go to the home page</Link>
    </div>
  </main>;
}
