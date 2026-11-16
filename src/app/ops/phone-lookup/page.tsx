'use client';

import { useMemo, useState } from 'react';
import WhatsAppLink from '@/components/ops/WhatsAppLink';
import type { PhoneHit } from '@/lib/zoho-client';

// Paste a list of customers (any columns, one per line, with an email in each
// line) and look up their phone numbers in Zoho: Leads, Contacts and Deals,
// by email first and by name as a fallback.

interface Row {
  n: number;
  name: string;
  email: string;
  rest: string[]; // remaining columns (country, magnification…) passed through
}

interface Result {
  state: 'pending' | 'done' | 'error';
  hits: PhoneHit[];
  found: string[];
  errors: string[];
}

const EMAIL_RE = /[A-Z0-9._%+'-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const BATCH = 5;

function parse(text: string): Row[] {
  const rows: Row[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(EMAIL_RE);
    if (!m) continue; // header or blank
    const email = m[0];
    const before = line.slice(0, m.index).split('\t').map(s => s.trim()).filter(Boolean);
    const after = line.slice((m.index ?? 0) + email.length).split('\t').map(s => s.trim()).filter(Boolean);
    // Drop a leading row number ("1", "1.", "#1")
    if (before.length > 1 && /^#?\d+\.?$/.test(before[0])) before.shift();
    let name = before.join(' ');
    if (before.length === 1) name = before[0].replace(/^#?\d+[.)]?\s+/, '');
    rows.push({ n: rows.length + 1, name, email, rest: after });
  }
  return rows;
}

const digits = (p: string) => p.replace(/[^\d]/g, '');

// Best number first: email matches before name matches, mobiles before landlines.
const FIELD_RANK: Record<string, number> = { Mobile: 0, Phone: 1, Home_Phone: 2, Other_Phone: 3 };
const MODULE_RANK: Record<string, number> = { Lead: 0, Contact: 1, Deal: 2 };
function distinctNumbers(hits: PhoneHit[]): PhoneHit[] {
  const sorted = [...hits].sort((a, b) =>
    (a.matchedBy === b.matchedBy ? 0 : a.matchedBy === 'email' ? -1 : 1) ||
    (FIELD_RANK[a.field] ?? 9) - (FIELD_RANK[b.field] ?? 9) ||
    (MODULE_RANK[a.module] ?? 9) - (MODULE_RANK[b.module] ?? 9));
  const seen = new Set<string>();
  return sorted.filter(h => {
    const d = digits(h.phone).slice(-9); // ignore country-code formatting differences
    if (!d || seen.has(d)) return false;
    seen.add(d);
    return true;
  });
}
const sourceLabel = (h: PhoneHit) =>
  `${h.module} ${h.field.replace('_', ' ').toLowerCase()}${h.matchedBy === 'name' ? ' (name match)' : ''}`;

export default function PhoneLookupPage() {
  const [text, setText] = useState('');
  const rows = useMemo(() => parse(text), [text]);
  const [locked, setLocked] = useState<Row[] | null>(null);
  const [results, setResults] = useState<Record<number, Result>>({});
  const [running, setRunning] = useState(false);
  const [fatal, setFatal] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const list = locked ?? rows;
  const doneCount = Object.values(results).filter(r => r.state !== 'pending').length;
  const foundCount = list.filter(r => (results[r.n]?.hits.length ?? 0) > 0).length;

  const run = async () => {
    const todo = rows;
    setLocked(todo);
    setFatal(null);
    setRunning(true);
    setResults(Object.fromEntries(todo.map(r => [r.n, { state: 'pending', hits: [], found: [], errors: [] } as Result])));
    for (let i = 0; i < todo.length; i += BATCH) {
      const batch = todo.slice(i, i + BATCH);
      try {
        const res = await fetch('/api/ops/phone-lookup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rows: batch.map(r => ({ name: r.name, email: r.email })) }),
        });
        const j = await res.json();
        if (!res.ok) throw new Error(j?.error || `Server ${res.status}`);
        setResults(prev => {
          const next = { ...prev };
          batch.forEach((r, k) => {
            const out = j.results[k];
            next[r.n] = { state: 'done', hits: out?.hits || [], found: out?.found || [], errors: out?.errors || [] };
          });
          return next;
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed';
        setResults(prev => {
          const next = { ...prev };
          batch.forEach(r => { next[r.n] = { state: 'error', hits: [], found: [], errors: [msg] }; });
          return next;
        });
        if (/not configured/i.test(msg)) { setFatal(msg); break; }
      }
    }
    setRunning(false);
  };

  const reset = () => { setLocked(null); setResults({}); setFatal(null); };

  // Export: original columns + best phone + any other numbers + source
  const exportRows = () => list.map(r => {
    const nums = distinctNumbers(results[r.n]?.hits || []);
    return [String(r.n), r.name, r.email, ...r.rest, nums[0]?.phone || '', nums.slice(1).map(h => h.phone).join(' / '), nums[0] ? sourceLabel(nums[0]) : 'Not found'];
  });
  const maxRest = Math.max(0, ...list.map(r => r.rest.length));
  const header = ['#', 'Customer', 'Email', ...Array.from({ length: maxRest }, (_, i) => (maxRest === 2 ? ['Country', 'Magnification'][i] : `Col ${i + 4}`)), 'Phone', 'Other numbers', 'Source'];

  const copyTsv = async () => {
    const tsv = [header, ...exportRows()].map(r => r.join('\t')).join('\n');
    try { await navigator.clipboard.writeText(tsv); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* ignore */ }
  };
  const downloadCsv = () => {
    const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const csv = [header, ...exportRows()].map(r => r.map(esc).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `phone-lookup-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-[1400px] mx-auto px-5 py-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white tracking-tight">Phone lookup</h1>
        <p className="text-xs text-dim mt-1">
          Paste customers (one per line, each with an email). Zoho Leads, Contacts and Deals are searched by email, then by name.
        </p>
      </div>

      {!locked && (
        <div className="rounded-2xl border border-[#1A1A1A] bg-surface p-5 mb-4">
          <textarea
            value={text}
            onChange={e => setText(e.target.value)}
            rows={10}
            placeholder={'#\tCustomer\tEmail\tCountry\tMagnification\n1\tJane Smith\tjane@example.com\tUK\t3.8x'}
            className="w-full bg-[#141414] border border-[#2A2A2A] rounded-lg px-3 py-2 text-[13px] font-mono text-white placeholder:text-dim focus:outline-none focus:border-emerald-400/50"
          />
          <div className="flex items-center justify-between mt-3">
            <span className="text-xs text-muted">{rows.length} customer{rows.length === 1 ? '' : 's'} detected</span>
            <button
              onClick={run}
              disabled={rows.length === 0}
              className="px-4 py-2 rounded-lg text-sm font-medium bg-emerald-400 text-black hover:bg-emerald-300 disabled:opacity-30 transition-colors"
            >
              Look up {rows.length || ''} in Zoho
            </button>
          </div>
        </div>
      )}

      {fatal && (
        <div className="mb-4 px-3 py-2 rounded-xl border border-red-500/30 bg-red-500/10 text-xs text-red-400">{fatal}</div>
      )}

      {locked && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <p className="text-sm text-white">
              {running ? `Searching… ${doneCount}/${list.length}` : `Done: ${foundCount} of ${list.length} have a number in Zoho`}
            </p>
            <div className="flex gap-2">
              <button onClick={copyTsv} disabled={running} className="px-3 py-1.5 rounded-lg text-xs border border-[#333] text-muted hover:text-white hover:border-[#555] disabled:opacity-40">
                {copied ? 'Copied' : 'Copy for Sheets'}
              </button>
              <button onClick={downloadCsv} disabled={running} className="px-3 py-1.5 rounded-lg text-xs border border-[#333] text-muted hover:text-white hover:border-[#555] disabled:opacity-40">
                Download CSV
              </button>
              <button onClick={reset} disabled={running} className="px-3 py-1.5 rounded-lg text-xs border border-[#333] text-muted hover:text-white hover:border-[#555] disabled:opacity-40">
                New list
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-[#1A1A1A] bg-surface overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-[0.12em] text-dim border-b border-[#1A1A1A]">
                  <th className="py-2.5 pl-4 pr-2">#</th>
                  <th className="py-2.5 px-2">Customer</th>
                  <th className="py-2.5 px-2">Phone</th>
                  <th className="py-2.5 px-2">Source</th>
                  <th className="py-2.5 px-2 pr-4">Zoho records found</th>
                </tr>
              </thead>
              <tbody>
                {list.map(r => {
                  const res = results[r.n];
                  const nums = distinctNumbers(res?.hits || []);
                  return (
                    <tr key={r.n} className="border-b border-[#1A1A1A]/60 last:border-0 align-top">
                      <td className="py-2.5 pl-4 pr-2 text-dim tabular-nums">{r.n}</td>
                      <td className="py-2.5 px-2">
                        <p className="text-white">{r.name || '—'}</p>
                        <p className="text-[10px] text-dim">{r.email}{r.rest.length ? ` · ${r.rest.join(' · ')}` : ''}</p>
                      </td>
                      <td className="py-2.5 px-2">
                        {!res || res.state === 'pending' ? (
                          <span className="text-dim">…</span>
                        ) : nums.length === 0 ? (
                          <span className={res.state === 'error' ? 'text-red-400' : 'text-amber-400'}>
                            {res.state === 'error' ? 'Lookup failed' : 'Not found'}
                          </span>
                        ) : (
                          <div className="space-y-1">
                            {nums.map((h, i) => (
                              <div key={i} className={i > 0 ? 'opacity-70' : ''}><WhatsAppLink phone={h.phone} /></div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-muted">
                        {nums.map((h, i) => <p key={i} className={h.matchedBy === 'name' ? 'text-amber-300' : ''}>{sourceLabel(h)}</p>)}
                      </td>
                      <td className="py-2.5 px-2 pr-4 text-dim">
                        {res?.found.map((f, i) => <p key={i}>{f}</p>)}
                        {res?.state === 'done' && res.found.length === 0 && <p>No record by email or name</p>}
                        {res?.errors.map((e, i) => <p key={`e${i}`} className="text-red-400">{e}</p>)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-dim mt-3">
            Amber sources were matched by name only, so check them before use. Where a customer has more than one number, the first is the best guess (email match, mobile first).
          </p>
        </>
      )}
    </div>
  );
}
