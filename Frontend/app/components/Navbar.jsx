'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export default function Navbar() {
  const pathname = usePathname();

  const navLinks = [
    { name: '📊 Dashboard', href: '/' },
    { name: '📥 Upload Judge JSON', href: '/upload' },
    { name: '🏭 Warehouses & Fleet', href: '/warehouses' },
    { name: '📦 SKU Catalog & Stock', href: '/catalog' },
  ];

  return (
    <nav className="bg-white border-b border-slate-200 sticky top-0 z-50 shadow-xs">
      <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="bg-emerald-500 text-white font-black p-2 rounded-xl text-lg shadow-sm">⚡</span>
          <div>
            <h1 className="text-base font-extrabold tracking-tight text-slate-900">EXCELSIOR INSTANT</h1>
            <p className="text-[10px] text-emerald-600 font-semibold tracking-wider">AHMEDABAD DARK STORE ENGINE</p>
          </div>
        </div>

        <div className="hidden md:flex items-center gap-2">
          {navLinks.map((link) => {
            const isActive = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`px-4 py-2 rounded-lg text-xs font-bold transition-all ${
                  isActive
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {link.name}
              </Link>
            );
          })}
        </div>

        <a 
          href="http://localhost:5000/api-docs" 
          target="_blank" 
          rel="noreferrer" 
          className="bg-slate-900 hover:bg-slate-800 text-white px-3 py-1.5 rounded-lg text-xs font-bold transition shadow-xs"
        >
          Swagger Docs 📚
        </a>
      </div>

      {/* Mobile Nav Bar */}
      <div className="flex md:hidden overflow-x-auto px-4 py-2 border-t border-slate-100 bg-white gap-2">
        {navLinks.map((link) => {
          const isActive = pathname === link.href;
          return (
            <Link
              key={link.href}
              href={link.href}
              className={`px-3 py-1.5 rounded-md text-xs font-bold whitespace-nowrap ${
                isActive ? 'bg-emerald-50 text-emerald-700' : 'text-slate-600 bg-slate-50'
              }`}
            >
              {link.name}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}