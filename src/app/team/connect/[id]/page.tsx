import { cookies, headers } from 'next/headers';
import Link from 'next/link';
import { getRequest } from '@/lib/connector-auth';
import { PEOPLE, PERSON_COOKIE, isPersonId } from '@/lib/handover-shared';

export const dynamic = 'force-dynamic';

export default async function ApprovePage({ params }: { params: { id: string } }) {
  const request = await getRequest(headers().get('host') || '', params.id);
  if (!request) {
    return (
      <Box>
        <h1 className="text-xl font-bold">This request has expired</h1>
        <p className="mt-2 text-sm text-muted">Go back to Claude and press Connect again.</p>
        <Link href="/team/connect" className="mt-5 inline-block text-sm text-sky-300 hover:underline">See the steps</Link>
      </Box>
    );
  }
  const saved = cookies().get(PERSON_COOKIE)?.value;
  return (
    <Box>
      <h1 className="text-xl font-bold">Connect Claude to the dashboard?</h1>
      <p className="mt-2 text-sm text-muted">You&apos;ll go back to {new URL(request.redirectUri).hostname}. Claude will be able to:</p>
      <ul className="mt-3 list-disc pl-5 space-y-1 text-sm text-gray-300">
        <li>Read handovers, daily tasks and customer follow-ups, including names and phone numbers</li>
        <li>Tick items off in your name</li>
        <li>Save handover drafts for you to confirm</li>
      </ul>
      <form method="post" action="/api/oauth/approve" className="mt-6">
        <input type="hidden" name="id" value={params.id} />
        <label className="block text-sm">Your name
          <select name="person" required defaultValue={isPersonId(saved) ? saved : ''} className="mt-2 block w-full rounded-lg border border-[#333] bg-[#0A0A0A] px-3 py-2.5 text-sm">
            <option value="" disabled>Choose your name</option>
            {PEOPLE.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <div className="mt-5 flex gap-3">
          <button name="decision" value="approve" className="px-4 py-2 rounded-lg text-sm font-medium bg-sky-400 text-black hover:bg-sky-300">Connect</button>
          <button name="decision" value="deny" formNoValidate className="px-4 py-2 rounded-lg text-sm border border-[#333] text-muted hover:text-white">Cancel</button>
        </div>
      </form>
    </Box>
  );
}

function Box({ children }: { children: React.ReactNode }) {
  return <div className="max-w-md mx-auto px-4 py-16"><div className="rounded-2xl border border-[#1A1A1A] bg-surface p-6 text-white">{children}</div></div>;
}
