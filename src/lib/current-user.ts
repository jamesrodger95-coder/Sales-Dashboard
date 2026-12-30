import type { NextRequest } from 'next/server';
import { cookieName, sessionUser } from './dashboard-session';
import { isPersonId, type PersonId } from './handover-shared';

/** The signed-in person, for routes that record who did what. */
export async function currentUser(request: NextRequest): Promise<PersonId | null> {
  const user = await sessionUser(request.headers.get('host') || '', request.cookies.get(cookieName)?.value);
  return isPersonId(user) ? user : null;
}
