'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import PersonPicker from './PersonPicker';
import { TEAM } from '@/lib/team-shared';

const navItems = [
  { href: '/team', label: 'Overview' },
  { href: '/team/handover', label: 'Handover' },
  ...TEAM.map(m => ({ href: `/team/${m.id}`, label: m.name })),
  { href: '/team/connect', label: 'Connect Claude' },
];

export default function TeamNav() {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-40 bg-[#0A0A0A]/95 backdrop-blur border-b border-sky-400/20">
      <div className="max-w-[1400px] mx-auto px-4 sm:px-5 h-14 flex items-center justify-between gap-4">
        <Link href="/team" className="flex items-center gap-2 shrink-0">
          <span className="w-2 h-2 rounded-full bg-sky-400" aria-hidden="true" />
          <span className="text-white font-bold tracking-tight text-[15px]">
            Bryant Dental <span className="text-sky-400">Team</span>
          </span>
        </Link>
        <nav className="ml-auto flex items-center gap-1 overflow-x-auto">
          {navItems.map(item => {
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${
                  isActive
                    ? 'bg-sky-400/15 text-sky-300 border border-sky-400/40'
                    : 'text-muted border border-transparent hover:text-white hover:border-[#333]'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <PersonPicker />
      </div>
    </header>
  );
}
