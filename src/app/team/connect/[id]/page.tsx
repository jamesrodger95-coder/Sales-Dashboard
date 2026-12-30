import { cookies, headers } from 'next/headers';
import Link from 'next/link';
import { getRequest } from '@/lib/connector-auth';
import { cookieName, sessionUser } from '@/lib/dashboard-session';
import { isPersonId, personName } from '@/lib/handover-shared';

export const dynamic = 'force-dynamic';

export default async function ApprovePage({ params }: { params: { id: string } }) {
  const host = headers().get('host') || '';
  const [request, user] = await Promise.all([getRequest(host, params.id), sessionUser(host, cookies().get(cookieName)?.value)]);
  if (!request || !isPersonId(user)) {
    return (
      <Box>
        <h1 className="text-xl font-bold">This request has expired</h1>
        <p className="mt-2 text-sm text-muted">Go back to Claude and press Connect again.</p>
        <Link href="/team/connect" className="mt-5 inline-block text-sm text-sky-300 hover:underline">See the steps</Link>
      </Box>
    );
  }
  const name = personName(user);
  return (
    <Box>
      <h1 className="text-xl font-bold">Connect Claude as {name}?</h1>
      <p className="mt-2 text-sm text-muted">You&apos;ll go back to {new URL(request.redirectUri).hostname}. Claude will be able to:</p>
      <ul className="mt-3 list-disc pl-5 space-y-1 text-sm text-gray-300">
        <li>Read handovers, daily tasks and customer follow-ups, including names and phone numbers</li>
        <li>Tick items off as {name}</li>
        <li>Save handover drafts for {name} to confirm</li>
      </ul>
      <form method="post" action="/api/oauth/approve" className="mt-6 flex gap-3">
        <input type="hidden" name="id" value={params.id} />
        <button name="decision" value="approve" className="px-4 py-2 rounded-lg text-sm font-medium bg-sky-400 text-black hover:bg-sky-300">Connect as {name}</button>
        <button name="decision" value="deny" className="px-4 py-2 rounded-lg text-sm border border-[#333] text-muted hover:text-white">Cancel</button>
      </form>
      <form method="post" action="/api/session" className="mt-5 text-xs text-muted">
        <input type="hidden" name="action" value="logout" />
        Not {name}? <button className="underline hover:text-white">Sign out</button>, then press Connect in Claude again.
      </form>
    </Box>
  );
}

function Box({ children }: { children: React.ReactNode }) {
  return <div className="max-w-md mx-auto px-4 py-16"><div className="rounded-2xl border border-[#1A1A1A] bg-surface p-6 text-white">{children}</div></div>;
}
