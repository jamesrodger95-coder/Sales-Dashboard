import { headers } from 'next/headers';
import CopyButton from '@/components/ops/CopyButton';
import { resourceOf } from '@/lib/connector-auth';

export const dynamic = 'force-dynamic';

const PROMPT = `Use the Bryant Dental Dashboard connector to get my shift brief. Then give me a short plan for today, in this order:
1. Problems and anything overdue
2. Items handed to me, with who they came from
3. Customer follow-ups due today, grouped by type with the customer names
4. My other daily tasks
Then check my work email and calendar for anything that affects these.
Tell me about any warnings in the brief. Don't tick anything off, send anything or change Zoho.`;

export default function ConnectPage() {
  const url = resourceOf(headers().get('host') || '');
  return (
    <div className="max-w-[720px] mx-auto px-4 sm:px-5 py-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white tracking-tight">Connect Claude</h1>
        <p className="text-sm text-muted mt-1">Let your Claude read handovers, your tasks and the follow-ups you have due.</p>
      </div>
      <Step title="1. Add the connector">
        <p>In Claude, go to Customize, then Connectors, and add a custom connector with this address. On a Team plan, an owner adds it once for everyone.</p>
        <Copy text={url} />
      </Step>
      <Step title="2. Connect as yourself">
        <p>Press Connect, sign in with your own dashboard username and password, then approve. Claude will act under your name, so don&apos;t use someone else&apos;s login.</p>
      </Step>
      <Step title="3. Set up your start-of-shift brief">
        <p>In Claude, create a scheduled task for about 15 minutes before your shift, with this prompt.</p>
        <Copy text={PROMPT} />
      </Step>
      <p className="text-xs text-muted">Claude can tick items off when you ask it to, and save a handover for you to confirm. It can&apos;t change Zoho or message customers through this connector.</p>
    </div>
  );
}

function Step({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="rounded-2xl border border-[#1A1A1A] bg-surface p-5 text-sm text-gray-300 space-y-3"><h2 className="font-semibold text-white">{title}</h2>{children}</section>;
}
function Copy({ text }: { text: string }) {
  return (
    <div className="rounded-lg bg-[#0A0A0A] border border-[#222] p-3">
      <pre className="whitespace-pre-wrap break-words font-sans text-sm text-white">{text}</pre>
      <div className="mt-3"><CopyButton value={text} label="Copy" size="md" /></div>
    </div>
  );
}
