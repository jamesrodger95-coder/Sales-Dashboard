import { accounts } from './dashboard-accounts';
import { getKvCreds, kvDel, kvGet } from './kv-client';

export const cookieName = '__Host-sales-session';
export const sessionSeconds = 12 * 60 * 60;
const randomKey = /^[A-Za-z0-9_-]{43}$/;
const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');

async function digest(input: string) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))));
}

interface Session { user: string; version: string; expires: number }

async function sessionKey(host: string, token: string) {
  return 'sales-session:' + await digest(host + '/' + token);
}

export async function signIn(host: string, user: string, password: string) {
  if (!randomKey.test(password) || !Object.prototype.hasOwnProperty.call(accounts, user)) return null;
  const version = await digest(password);
  if (accounts[user] !== version) return null;

  const kv = getKvCreds();
  if (!kv) throw new Error('Session store unavailable');
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const session: Session = { user, version, expires: Date.now() + sessionSeconds * 1000 };
  const res = await fetch(kv.url, {
    method: 'POST', cache: 'no-store',
    headers: { Authorization: 'Bearer ' + kv.token, 'Content-Type': 'application/json' },
    body: JSON.stringify(['SET', await sessionKey(host, token), JSON.stringify(session), 'EX', sessionSeconds]),
  });
  if (!res.ok || (await res.json()).result !== 'OK') throw new Error('Session store unavailable');
  return token;
}

/** Who this session belongs to, or null when it isn't valid. */
export async function sessionUser(host: string, token?: string): Promise<string | null> {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const session = await kvGet<Session>(await sessionKey(host, token));
  const valid = !!session && session.expires > Date.now() && typeof session.version === 'string'
    && accounts[session.user] === session.version;
  return valid ? session.user : null;
}

export async function signedIn(host: string, token?: string) {
  return !!await sessionUser(host, token);
}

export async function signOut(host: string, token?: string) {
  if (token && /^[a-f0-9]{64}$/.test(token)) await kvDel(await sessionKey(host, token));
}
