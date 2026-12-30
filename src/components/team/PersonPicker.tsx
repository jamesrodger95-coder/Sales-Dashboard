'use client';

import { useEffect, useState } from 'react';
import { PEOPLE, PERSON_COOKIE, isPersonId } from '@/lib/handover-shared';

/** "I'm Claire": remembered on this device, so handovers and ticks carry a name. */
export default function PersonPicker() {
  const [person, setPerson] = useState('');
  useEffect(() => {
    const saved = document.cookie.split('; ').find(c => c.startsWith(PERSON_COOKIE + '='))?.split('=')[1];
    if (isPersonId(saved)) setPerson(saved);
  }, []);

  const choose = (id: string) => {
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${PERSON_COOKIE}=${id}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
    window.location.reload();
  };

  return (
    <select
      value={person} onChange={e => choose(e.target.value)} aria-label="Who are you?"
      className={`shrink-0 bg-[#0A0A0A] border rounded-full px-2.5 py-1.5 text-xs text-white ${person ? 'border-[#333]' : 'border-amber-400/60'}`}
    >
      <option value="" disabled>Who are you?</option>
      {PEOPLE.map(p => <option key={p.id} value={p.id}>I&apos;m {p.name}</option>)}
    </select>
  );
}
