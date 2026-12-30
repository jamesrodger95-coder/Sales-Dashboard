// OAuth for the Claude connector. Each person approves the connection while
// signed in to the dashboard, so Claude always acts as a named person.
//
// - Only Claude's own callback address is accepted, so an approval can't be
//   sent anywhere else. That also means clients don't need storing.
// - Codes and tokens are stored as hashes. Codes work once.
// - Replacing or removing someone's dashboard key cuts off their connector too.

import { accounts } from './dashboard-accounts';
import { kvCommand } from './kv-client';
import { isPersonId, type PersonId } from './handover-shared';

export const CLIENT_ID = 'claude';
export const REDIRECT_URIS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'];
export const ACCESS_SECONDS = 60 * 60;
const REFRESH_SECONDS = 90 * 24 * 60 * 60;
const REQUEST_SECONDS = 10 * 60;
const CODE_SECONDS = 2 * 60;
// A replaced refresh token keeps working briefly, in case the reply was lost.
const REFRESH_GRACE_SECONDS = 2 * 60;

const TOKEN = /^[a-f0-9]{64}$/;
const hex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
const random = (bytes = 32) => hex(crypto.getRandomValues(new Uint8Array(bytes)));
const sha256 = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const slot = async (kind: 'access' | 'refresh' | 'code' | 'request', host: string, secret: string) =>
  `connector:${kind}:${hex(await sha256(`${host}/${secret}`))}`;

export function originOf(host: string): string {
  return `${host.startsWith('localhost:') ? 'http' : 'https'}://${host}`;
}
export const resourceOf = (host: string) => `${originOf(host)}/api/mcp`;

export interface AuthRequest { redirectUri: string; challenge: string; state: string }
interface Grant { user: string; version: string }

async function put(key: string, value: unknown, seconds: number) {
  await kvCommand('SET', key, JSON.stringify(value), 'EX', seconds);
}
const read = <T>(raw: string | null): T | null => (raw ? JSON.parse(raw) as T : null);

function live(grant: Grant | null): PersonId | null {
  return grant && isPersonId(grant.user) && accounts[grant.user] === grant.version ? grant.user : null;
}

export async function saveRequest(host: string, request: AuthRequest): Promise<string> {
  const id = random();
  await put(await slot('request', host, id), request, REQUEST_SECONDS);
  return id;
}
export async function getRequest(host: string, id: string): Promise<AuthRequest | null> {
  return TOKEN.test(id) ? read<AuthRequest>(await kvCommand('GET', await slot('request', host, id))) : null;
}

/** Use up the request and return a one-time code for the person who approved it. */
export async function approveRequest(host: string, id: string, user: PersonId): Promise<{ request: AuthRequest; code: string } | null> {
  const request = await takeRequest(host, id);
  if (!request) return null;
  const code = random();
  await put(await slot('code', host, code), { user, version: accounts[user], ...request }, CODE_SECONDS);
  return { request, code };
}
export async function takeRequest(host: string, id: string): Promise<AuthRequest | null> {
  return TOKEN.test(id) ? read<AuthRequest>(await kvCommand('GETDEL', await slot('request', host, id))) : null;
}

export interface Tokens { access_token: string; token_type: 'Bearer'; expires_in: number; refresh_token: string }
async function issue(host: string, user: PersonId): Promise<Tokens> {
  const grant: Grant = { user, version: accounts[user] };
  const access = random(), refresh = random();
  await put(await slot('access', host, access), grant, ACCESS_SECONDS);
  await put(await slot('refresh', host, refresh), grant, REFRESH_SECONDS);
  return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_SECONDS, refresh_token: refresh };
}

export async function exchangeCode(host: string, code: string, verifier: string, redirectUri: string): Promise<Tokens | null> {
  if (!TOKEN.test(code) || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return null;
  const saved = read<Grant & AuthRequest>(await kvCommand('GETDEL', await slot('code', host, code)));
  const user = live(saved);
  if (!saved || !user || saved.redirectUri !== redirectUri) return null;
  const challenge = Buffer.from(await sha256(verifier)).toString('base64url');
  return challenge === saved.challenge ? issue(host, user) : null;
}

export async function refreshTokens(host: string, token: string): Promise<Tokens | null> {
  if (!TOKEN.test(token)) return null;
  const key = await slot('refresh', host, token);
  const user = live(read<Grant>(await kvCommand('GET', key)));
  if (!user) return null;
  const tokens = await issue(host, user);
  await kvCommand('EXPIRE', key, REFRESH_GRACE_SECONDS, 'LT');
  return tokens;
}

export async function connectorUser(host: string, authorization: string | null): Promise<PersonId | null> {
  const token = authorization?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1];
  return token ? live(read<Grant>(await kvCommand('GET', await slot('access', host, token)))) : null;
}
