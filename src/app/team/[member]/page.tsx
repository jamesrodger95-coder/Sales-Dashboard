import { notFound } from 'next/navigation';
import MemberHub from '@/components/team/MemberHub';
import { TEAM, isMemberId } from '@/lib/team-shared';

export function generateStaticParams() {
  return TEAM.map(m => ({ member: m.id }));
}

export default function MemberPage({ params }: { params: { member: string } }) {
  if (!isMemberId(params.member)) notFound();
  return <MemberHub memberId={params.member} />;
}
