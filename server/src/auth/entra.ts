// Entra ID girişi: OIDC authorization code + PKCE (openid-client 6), dizine özgü uç, tid + oid bağı.
// Otomatik hesap açma yok: kullanıcı `users` tablosunda önceden kayıtlı (ya da e-postayla bekleyen) ve aktif olmalı.
import type { Id } from '@os/domain';
import * as oidc from 'openid-client';
import type { Config } from '../config.ts';
import type { Db } from '../db.ts';
import { AppError } from '../errors.ts';
import { csrfMatches } from './session.ts';

export const ENTRA_AUTHORITY = 'https://login.microsoftonline.com';
/** Tarayıcıyı akışa bağlayan state çerezi. */
export const FLOW_COOKIE = 'os_oidc';
export const FLOW_COOKIE_PATH = '/api/auth/entra';
export const FLOW_MINUTES = 10;
const DISCOVERY_TTL_MS = 60 * 60_000;

export type DenyReason = 'claims' | 'tenant' | 'guest' | 'unknown' | 'inactive';
export type EntraResult =
  | { ok: true; userId: Id }
  | { ok: false; status: 400; reason: 'state' | 'oidc' }
  | { ok: false; status: 403; reason: DenyReason; tid: string; oid: string };

type EntraCfg = NonNullable<Config['entra']>;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export class Entra {
  readonly issuer: URL;
  private readonly cfg: EntraCfg;
  private readonly fetchImpl: typeof fetch | undefined;
  private cache: { at: number; config: Promise<oidc.Configuration> } | null = null;

  constructor(cfg: EntraCfg, fetchImpl?: typeof fetch) {
    this.cfg = cfg;
    this.fetchImpl = fetchImpl;
    this.issuer = new URL(`${ENTRA_AUTHORITY}/${encodeURIComponent(cfg.tenantId)}/v2.0`);
  }

  /** Keşif belgesi bir saat önbellekte; hata olursa bir sonraki istekte yeniden denenir. */
  private configuration(now = Date.now()): Promise<oidc.Configuration> {
    if (!this.cache || now - this.cache.at > DISCOVERY_TTL_MS) {
      const f = this.fetchImpl;
      const options: oidc.DiscoveryRequestOptions | undefined = f
        ? { [oidc.customFetch]: (url: string, o: oidc.CustomFetchOptions) => f(url, o as RequestInit) }
        : undefined;
      const config = oidc.discovery(this.issuer, this.cfg.clientId, undefined, oidc.ClientSecretPost(this.cfg.clientSecret), options);
      const entry = { at: now, config };
      this.cache = entry;
      config.catch(() => { if (this.cache === entry) this.cache = null; });
    }
    return this.cache.config;
  }

  private async configurationOr503(): Promise<oidc.Configuration> {
    try {
      return await this.configuration();
    } catch {
      throw new AppError(503, 'entra_unavailable');
    }
  }

  /** Akışı başlatır: state/nonce/PKCE doğrulayıcı veritabanına (10 dk), state ayrıca tarayıcı çerezine. */
  async begin(db: Db, redirectUri: string, now = new Date()): Promise<{ url: string; state: string }> {
    const config = await this.configurationOr503();
    const verifier = oidc.randomPKCECodeVerifier();
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();
    await db.query('delete from oidc_flows where expires_at <= $1', [now]);
    await db.query('insert into oidc_flows(state, nonce, verifier, expires_at) values ($1,$2,$3,$4)',
      [state, nonce, verifier, new Date(now.getTime() + FLOW_MINUTES * 60_000)]);
    const url = oidc.buildAuthorizationUrl(config, {
      redirect_uri: redirectUri,
      scope: 'openid profile email',
      response_mode: 'query',
      state,
      nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
    return { url: url.href, state };
  }

  /**
   * Dönüş: state çerezle eşleşmeli ve tek kullanımlık; kod PKCE ile jetona çevrilir; kimlik jetonu (imza, iss, aud,
   * nonce, süre) openid-client tarafından doğrulanır. Ardından tid, konuk hesap ve kayıt denetlenir.
   */
  async complete(db: Db, redirectUri: string, query: URLSearchParams, cookieState: string | undefined, now = new Date()): Promise<EntraResult> {
    const state = query.get('state') ?? '';
    if (!cookieState || !csrfMatches(cookieState, state)) return { ok: false, status: 400, reason: 'state' };
    const { rows } = await db.query<{ nonce: string; verifier: string }>(
      'delete from oidc_flows where state = $1 and expires_at > $2 returning nonce, verifier', [state, now]);
    const flow = rows[0];
    if (!flow) return { ok: false, status: 400, reason: 'state' };

    const config = await this.configurationOr503();
    let claims: oidc.IDToken | undefined;
    try {
      const current = new URL(redirectUri);
      current.search = query.toString();
      const tokens = await oidc.authorizationCodeGrant(config, current, {
        pkceCodeVerifier: flow.verifier, expectedState: state, expectedNonce: flow.nonce, idTokenExpected: true,
      });
      claims = tokens.claims();
    } catch {
      return { ok: false, status: 400, reason: 'oidc' };
    }
    if (!claims) return { ok: false, status: 400, reason: 'oidc' };
    return resolveEntraUser(db, claims, this.cfg.tenantId, this.issuer.href);
  }
}

/** Konuk (B2B) hesap mı: `acct=1` ya da kiracının kendisi dışında bir kimlik sağlayıcı (`idp`). */
export function isGuest(claims: Record<string, unknown>, tenantId: string, issuer: string): boolean {
  if (claims.acct === 1 || claims.acct === '1') return true;
  const idp = str(claims.idp).toLowerCase();
  if (idp === '') return false;
  const own = [issuer.toLowerCase(), `https://sts.windows.net/${tenantId.toLowerCase()}/`];
  return !own.includes(idp);
}

/**
 * Kimlik → kullanıcı. Önce (tid, oid); yoksa aynı kiracıda oid'si boş (bekleyen) ve e-postası
 * `preferred_username`/`email` talebiyle eşleşen tek kayıt bulunur ve oid bağlanır. Pasif hesap reddedilir.
 */
export async function resolveEntraUser(db: Db, claims: Record<string, unknown>, tenantId: string, issuer: string): Promise<EntraResult> {
  const tid = str(claims.tid).slice(0, 100);
  const oid = str(claims.oid).slice(0, 100);
  const deny = (reason: DenyReason): EntraResult => ({ ok: false, status: 403, reason, tid, oid });
  if (!tid || !oid) return deny('claims');
  if (tid.toLowerCase() !== tenantId.toLowerCase()) return deny('tenant');
  if (isGuest(claims, tenantId, issuer)) return deny('guest');

  let user = (await db.query<{ id: string; active: boolean }>(
    'select id, active from users where lower(entra_tid) = lower($1) and entra_oid = $2', [tid, oid])).rows[0];

  if (!user) {
    const emails = [...new Set([str(claims.preferred_username), str(claims.email)].map((e) => e.trim().toLowerCase()).filter((e) => e.includes('@')))];
    if (emails.length === 0) return deny('unknown');
    const pending = (await db.query<{ id: string; active: boolean }>(
      `select id, active from users where entra_oid is null and lower(entra_tid) = lower($1) and lower(email) = any($2::text[])`,
      [tid, emails])).rows;
    if (pending.length !== 1) return deny('unknown');
    if (!pending[0]!.active) return deny('inactive');
    try {
      const bound = await db.query<{ id: string; active: boolean }>(
        'update users set entra_oid = $2 where id = $1 and entra_oid is null returning id, active', [pending[0]!.id, oid]);
      user = bound.rows[0];
    } catch (e) {
      // Eşzamanlı ilk giriş: (tid, oid) bu arada başka satıra yazıldı → tekillik ihlali; 500 değil ret.
      if ((e as { code?: unknown }).code === '23505') return deny('unknown');
      throw e;
    }
    if (!user) return deny('unknown'); // eşzamanlı bağlama
  }
  if (!user.active) return deny('inactive');

  // Admin ad vermediyse Entra'daki ad kullanılır; verilmiş ad ezilmez.
  const name = str(claims.name).trim().slice(0, 200);
  if (name) await db.query(`update users set display_name = $2::text where id = $1 and display_name = ''`, [user.id, name]);
  return { ok: true, userId: user.id };
}
