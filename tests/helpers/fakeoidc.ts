import { createHash, createSign, generateKeyPairSync, randomBytes } from 'node:crypto';

/**
 * Sahte Entra ID (OIDC) sağlayıcı — video-portal'daki sahte sağlayıcıdan uyarlandı. Gerçek Entra değildir.
 * HTTP sunucusu yerine `fetch` işlevi sunar: uygulama gerçek ihraççı adresini
 * (`https://login.microsoftonline.com/{tenant}/v2.0`) kullanır, istekler buraya yönlenir; üretim kodunda
 * "güvensiz istek" ayarı gerekmez. Keşif, JWKS, PKCE + istemci sırrı doğrulayan token ucu, RS256 kimlik jetonu.
 */
export class FakeOidc {
  tenant = '7c1d2e3f-0000-4000-8000-00000000a001';
  clientId = 'client-1';
  clientSecret = 'client-secret-1';
  pkceFailures = 0;
  tokenCalls = 0;
  private key = generateKeyPairSync('rsa', { modulusLength: 2048 });
  private codes = new Map<string, { challenge: string; nonce: string; claims: Record<string, unknown> }>();

  get base(): string { return 'https://login.microsoftonline.com'; }
  get issuer(): string { return `${this.base}/${this.tenant}/v2.0`; }

  /** Uygulamaya `oidcFetch` olarak verilir. */
  fetch: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const p = url.pathname;
    if (url.origin !== this.base) return new Response('not found', { status: 404 });
    if (p === `/${this.tenant}/v2.0/.well-known/openid-configuration`) {
      return Response.json({
        issuer: this.issuer,
        authorization_endpoint: `${this.base}/${this.tenant}/oauth2/v2.0/authorize`,
        token_endpoint: `${this.base}/${this.tenant}/oauth2/v2.0/token`,
        jwks_uri: `${this.base}/${this.tenant}/discovery/v2.0/keys`,
        response_types_supported: ['code', 'id_token', 'code id_token'],
        subject_types_supported: ['pairwise'],
        id_token_signing_alg_values_supported: ['RS256'],
        token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'],
        code_challenge_methods_supported: ['S256'],
      });
    }
    if (p === `/${this.tenant}/discovery/v2.0/keys`) {
      return Response.json({ keys: [{ ...this.key.publicKey.export({ format: 'jwk' }), kid: 'k1', use: 'sig', alg: 'RS256' }] });
    }
    if (p === `/${this.tenant}/oauth2/v2.0/token` && init?.method === 'POST') {
      this.tokenCalls++;
      const form = new URLSearchParams(String(init.body ?? ''));
      const c = this.codes.get(form.get('code') ?? '');
      if (form.get('client_secret') !== this.clientSecret || form.get('client_id') !== this.clientId || !c) {
        return Response.json({ error: 'invalid_grant' }, { status: 400 });
      }
      const challenge = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
      if (challenge !== c.challenge) { this.pkceFailures++; return Response.json({ error: 'invalid_grant', error_description: 'PKCE' }, { status: 400 }); }
      this.codes.delete(form.get('code')!);
      const now = Math.floor(Date.now() / 1000);
      const idToken = this.sign({
        iss: this.issuer, aud: this.clientId, iat: now, nbf: now, exp: now + 600, nonce: c.nonce, sub: 'sub-1', ver: '2.0', ...c.claims,
      });
      return Response.json({ access_token: 'at', token_type: 'Bearer', expires_in: 3600, id_token: idToken });
    }
    return new Response('not found', { status: 404 });
  };

  private sign(payload: Record<string, unknown>): string {
    const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const input = `${enc({ alg: 'RS256', typ: 'JWT', kid: 'k1' })}.${enc(payload)}`;
    return `${input}.${createSign('RSA-SHA256').update(input).sign(this.key.privateKey).toString('base64url')}`;
  }

  /** Tarayıcı adımı: yetkilendirme adresini "ziyaret eder", verilen taleplerle bir kod üretir. */
  authorize(authUrl: string, claims: Record<string, unknown>): { code: string; state: string; params: URLSearchParams } {
    const u = new URL(authUrl);
    const code = randomBytes(12).toString('hex');
    this.codes.set(code, { challenge: u.searchParams.get('code_challenge') ?? '', nonce: u.searchParams.get('nonce') ?? '', claims });
    return { code, state: u.searchParams.get('state') ?? '', params: u.searchParams };
  }
}
