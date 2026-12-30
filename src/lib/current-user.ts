import type { NextRequest } from 'next/server';
import { PERSON_COOKIE, isPersonId, type PersonId } from './handover-shared';

/** The name picked in the team menu. A label for who did what, not a login. */
export function currentUser(request: NextRequest): PersonId | null {
  const person = request.cookies.get(PERSON_COOKIE)?.value;
  return isPersonId(person) ? person : null;
}
