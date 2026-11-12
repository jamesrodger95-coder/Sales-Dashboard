import type { Metadata } from 'next';
import TeamNav from '@/components/team/TeamNav';

export const metadata: Metadata = {
  title: 'Bryant Dental Team',
  description: 'Daily and weekly task hubs for each team member.',
};

// Standalone section — its own nav, none of the sales-side assistants.
export default function TeamLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#0A0A0A] text-white">
      <TeamNav />
      <main className="min-h-[calc(100vh-3.5rem)]">{children}</main>
    </div>
  );
}
