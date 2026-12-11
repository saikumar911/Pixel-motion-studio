import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface OAuthRegisteredClient {
  clientId: string;
  clientSecretHash: Buffer | null;
  clientName: string;
  redirectUris: string[];
  grantTypes: string[];
  responseTypes: string[];
  tokenEndpointAuthMethod: 'none' | 'client_secret_post' | 'client_secret_basic';
  scope: string;
  createdAt: number;
}

export interface OAuthManagerOptions {
  stateFilePath?: string | null;
}

interface AuthorizationCodeRecord {
  codeHash: Buffer;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256' | 'plain';
  workspaceId: string;
  scope: string;
  expiresAt: number;
}

interface RefreshTokenRecord {
  tokenHash: Buffer;
  clientId: string;
  workspaceId: string;
  scope: string;
  expiresAt: number;
}

interface AccessTokenRecord {
  tokenHash: Buffer;
  clientId: string;
  workspaceId: string;
  scope: string;
  expiresAt: number;
}

interface PersistedOAuthState {
  clients: Array<{
    clientId: string;
    clientSecretHashHex: string | null;
    clientName: string;
    redirectUris: string[];
    grantTypes: string[];
    responseTypes: string[];
    tokenEndpointAuthMethod: 'none' | 'client_secret_post' | 'client_secret_basic';
    scope: string;
    createdAt: number;
  }>;
  authCodes?: Array<{
    hashHex: string;
    clientId: string;
    redirectUri: string;
    codeChallenge: string;
    codeChallengeMethod: 'S256' | 'plain';
    workspaceId: string;
    scope: string;
    expiresAt: number;
  }>;
  accessTokens: Array<{
    hashHex: string;
    clientId: string;
    workspaceId: string;
    scope: string;
    expiresAt: number;
  }>;
  refreshTokens: Array<{
    hashHex: string;
    clientId: string;
    workspaceId: string;
    scope: string;
    expiresAt: number;
  }>;
}

function sha256(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function base64UrlSha256(value: string): string {
  return crypto
    .createHash('sha256')
    .update(value, 'utf8')
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function safeEqualString(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

export function isValidOAuthRedirectUri(rawUri: string): boolean {
  try {
    const parsed = new URL(rawUri);
    if (parsed.protocol === 'https:') return true;
    if (parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function isTrustedMcpRedirectUri(rawUri: string): boolean {
  try {
    const parsed = new URL(rawUri);
    if (parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname)) {
      return true;
    }
    if (parsed.protocol !== 'https:') return false;

    const host = parsed.hostname.toLowerCase();
    const pathname = parsed.pathname;

    if ((host === 'claude.ai' || host === 'claude.com') && (pathname.startsWith('/api/mcp/') || pathname.startsWith('/oauth/'))) {
      return true;
    }
    if (
      (host === 'chatgpt.com' || host === 'chat.openai.com') &&
      (pathname === '/connector_platform_oauth_redirect' ||
        pathname.startsWith('/connector/oauth') ||
        pathname.startsWith('/aip/'))
    ) {
      return true;
    }
    if (host === 'platform.openai.com' && (pathname === '/apps-manage/oauth' || pathname.startsWith('/oauth'))) {
      return true;
    }
    if (host === 'gemini.google.com' || host === 'aistudio.google.com') {
      return true;
    }
    if ((host === 'vscode.dev' || host === 'insiders.vscode.dev') && pathname === '/redirect') {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function inferClientNameFromRedirectUri(rawUri: string, clientId: string): string {
  try {
    const parsed = new URL(rawUri);
    const host = parsed.hostname.toLowerCase();
    if (host === 'claude.ai' || host === 'claude.com') return 'Claude Connector';
    if (host === 'chatgpt.com' || host === 'chat.openai.com' || host === 'platform.openai.com') {
      return 'ChatGPT Connector';
    }
    if (host === 'gemini.google.com' || host === 'aistudio.google.com') return 'Gemini / AI Studio';
    if (host === 'vscode.dev' || host === 'insiders.vscode.dev') return 'VS Code MCP Client';
    if (isLoopbackHost(host)) return 'Local MCP Client';
  } catch {
    // ignore
  }
  if (clientId.startsWith('https://')) {
    try {
      return new URL(clientId).hostname;
    } catch {
      // ignore
    }
  }
  return 'MCP AI Connector';
}

function matchesRegisteredRedirectUri(registeredUris: string[], incomingUri: string): boolean {
  if (registeredUris.includes(incomingUri)) return true;
  // RFC 8252 Section 7.3: allow variable ephemeral port on loopback HTTP callbacks
  try {
    const incoming = new URL(incomingUri);
    if (incoming.protocol !== 'http:' || !isLoopbackHost(incoming.hostname)) {
      return false;
    }
    return registeredUris.some((raw) => {
      try {
        const reg = new URL(raw);
        return (
          reg.protocol === 'http:' &&
          reg.hostname === incoming.hostname &&
          reg.pathname === incoming.pathname
        );
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}

export class OAuthManager {
  private readonly clients = new Map<string, OAuthRegisteredClient>();
  private readonly authCodes = new Map<string, AuthorizationCodeRecord>();
  private readonly accessTokens = new Map<string, AccessTokenRecord>();
  private readonly refreshTokens = new Map<string, RefreshTokenRecord>();
  private readonly stateFilePath: string | null;

  constructor(options?: OAuthManagerOptions) {
    this.stateFilePath = options?.stateFilePath ?? null;
    this.loadState();
  }

  private loadState(): void {
    if (!this.stateFilePath) return;
    try {
      if (!fs.existsSync(this.stateFilePath)) return;
      const raw = fs.readFileSync(this.stateFilePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedOAuthState>;
      const now = Date.now();

      if (Array.isArray(parsed.clients)) {
        for (const c of parsed.clients) {
          if (!c || typeof c.clientId !== 'string' || !Array.isArray(c.redirectUris)) continue;
          this.clients.set(c.clientId, {
            clientId: c.clientId,
            clientSecretHash: c.clientSecretHashHex ? Buffer.from(c.clientSecretHashHex, 'hex') : null,
            clientName: typeof c.clientName === 'string' ? c.clientName : 'MCP AI Client',
            redirectUris: c.redirectUris.filter((u): u is string => typeof u === 'string'),
            grantTypes: Array.isArray(c.grantTypes) ? c.grantTypes : ['authorization_code', 'refresh_token'],
            responseTypes: Array.isArray(c.responseTypes) ? c.responseTypes : ['code'],
            tokenEndpointAuthMethod:
              c.tokenEndpointAuthMethod === 'client_secret_post' || c.tokenEndpointAuthMethod === 'client_secret_basic'
                ? c.tokenEndpointAuthMethod
                : 'none',
            scope: typeof c.scope === 'string' ? c.scope : 'mcp:tools mcp:resources',
            createdAt: typeof c.createdAt === 'number' ? c.createdAt : now,
          });
        }
      }

      if (Array.isArray(parsed.authCodes)) {
        for (const a of parsed.authCodes) {
          if (!a || typeof a.hashHex !== 'string' || typeof a.expiresAt !== 'number' || a.expiresAt <= now) continue;
          this.authCodes.set(a.hashHex, {
            codeHash: Buffer.from(a.hashHex, 'hex'),
            clientId: a.clientId,
            redirectUri: a.redirectUri,
            codeChallenge: typeof a.codeChallenge === 'string' ? a.codeChallenge : '',
            codeChallengeMethod: a.codeChallengeMethod === 'plain' ? 'plain' : 'S256',
            workspaceId: a.workspaceId,
            scope: a.scope,
            expiresAt: a.expiresAt,
          });
        }
      }

      if (Array.isArray(parsed.accessTokens)) {
        for (const t of parsed.accessTokens) {
          if (!t || typeof t.hashHex !== 'string' || typeof t.expiresAt !== 'number' || t.expiresAt <= now) continue;
          this.accessTokens.set(t.hashHex, {
            tokenHash: Buffer.from(t.hashHex, 'hex'),
            clientId: t.clientId,
            workspaceId: t.workspaceId,
            scope: t.scope,
            expiresAt: t.expiresAt,
          });
        }
      }

      if (Array.isArray(parsed.refreshTokens)) {
        for (const r of parsed.refreshTokens) {
          if (!r || typeof r.hashHex !== 'string' || typeof r.expiresAt !== 'number' || r.expiresAt <= now) continue;
          this.refreshTokens.set(r.hashHex, {
            tokenHash: Buffer.from(r.hashHex, 'hex'),
            clientId: r.clientId,
            workspaceId: r.workspaceId,
            scope: r.scope,
            expiresAt: r.expiresAt,
          });
        }
      }
    } catch {
      // Ignore corrupt or unreadable persisted OAuth state
    }
  }

  private saveState(): void {
    if (!this.stateFilePath) return;
    try {
      this.pruneExpired();
      const payload: PersistedOAuthState = {
        clients: Array.from(this.clients.values()).map((c) => ({
          clientId: c.clientId,
          clientSecretHashHex: c.clientSecretHash ? c.clientSecretHash.toString('hex') : null,
          clientName: c.clientName,
          redirectUris: c.redirectUris,
          grantTypes: c.grantTypes,
          responseTypes: c.responseTypes,
          tokenEndpointAuthMethod: c.tokenEndpointAuthMethod,
          scope: c.scope,
          createdAt: c.createdAt,
        })),
        authCodes: Array.from(this.authCodes.entries()).map(([hashHex, rec]) => ({
          hashHex,
          clientId: rec.clientId,
          redirectUri: rec.redirectUri,
          codeChallenge: rec.codeChallenge,
          codeChallengeMethod: rec.codeChallengeMethod,
          workspaceId: rec.workspaceId,
          scope: rec.scope,
          expiresAt: rec.expiresAt,
        })),
        accessTokens: Array.from(this.accessTokens.entries()).map(([hashHex, rec]) => ({
          hashHex,
          clientId: rec.clientId,
          workspaceId: rec.workspaceId,
          scope: rec.scope,
          expiresAt: rec.expiresAt,
        })),
        refreshTokens: Array.from(this.refreshTokens.entries()).map(([hashHex, rec]) => ({
          hashHex,
          clientId: rec.clientId,
          workspaceId: rec.workspaceId,
          scope: rec.scope,
          expiresAt: rec.expiresAt,
        })),
      };
      fs.mkdirSync(path.dirname(this.stateFilePath), { recursive: true });
      const tmpPath = `${this.stateFilePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmpPath, this.stateFilePath);
    } catch {
      // Ignore persistence errors on read-only environments
    }
  }

  private pruneExpired(): void {
    const now = Date.now();
    for (const [k, rec] of this.authCodes.entries()) {
      if (rec.expiresAt <= now) this.authCodes.delete(k);
    }
    for (const [k, rec] of this.accessTokens.entries()) {
      if (rec.expiresAt <= now) this.accessTokens.delete(k);
    }
    for (const [k, rec] of this.refreshTokens.entries()) {
      if (rec.expiresAt <= now) this.refreshTokens.delete(k);
    }
    if (this.clients.size > 500) {
      const firstKey = this.clients.keys().next().value;
      if (firstKey) this.clients.delete(firstKey);
    }
  }

  public registerClient(input: {
    client_name?: unknown;
    redirect_uris?: unknown;
    grant_types?: unknown;
    response_types?: unknown;
    token_endpoint_auth_method?: unknown;
    scope?: unknown;
  }): {
    client_id: string;
    client_secret?: string;
    client_id_issued_at: number;
    client_secret_expires_at?: number;
    client_name: string;
    redirect_uris: string[];
    grant_types: string[];
    response_types: string[];
    token_endpoint_auth_method: 'none' | 'client_secret_post' | 'client_secret_basic';
    scope: string;
  } {
    this.pruneExpired();

    const rawRedirects = Array.isArray(input.redirect_uris) ? input.redirect_uris : [];
    const redirectUris = rawRedirects
      .filter((u): u is string => typeof u === 'string' && isValidOAuthRedirectUri(u.trim()))
      .map((u) => u.trim());

    if (redirectUris.length === 0) {
      throw new Error('redirect_uris must include at least one valid https:// or localhost http:// URL.');
    }

    const authMethodRaw =
      typeof input.token_endpoint_auth_method === 'string' ? input.token_endpoint_auth_method : 'none';
    const tokenEndpointAuthMethod: OAuthRegisteredClient['tokenEndpointAuthMethod'] =
      authMethodRaw === 'client_secret_post' || authMethodRaw === 'client_secret_basic' ? authMethodRaw : 'none';

    const grantTypes = Array.isArray(input.grant_types)
      ? input.grant_types.filter((g): g is string => typeof g === 'string')
      : ['authorization_code', 'refresh_token'];
    const responseTypes = Array.isArray(input.response_types)
      ? input.response_types.filter((r): r is string => typeof r === 'string')
      : ['code'];

    const clientName =
      typeof input.client_name === 'string' && input.client_name.trim()
        ? input.client_name.trim().slice(0, 80)
        : 'MCP AI Client';
    const scope = typeof input.scope === 'string' && input.scope.trim() ? input.scope.trim() : 'mcp:tools mcp:resources';

    const clientId = `pm_client_${crypto.randomBytes(12).toString('hex')}`;
    const issuedAt = Math.floor(Date.now() / 1000);
    const plainSecret =
      tokenEndpointAuthMethod === 'none' ? undefined : `pm_sec_${crypto.randomBytes(24).toString('hex')}`;

    const client: OAuthRegisteredClient = {
      clientId,
      clientSecretHash: plainSecret ? sha256(plainSecret) : null,
      clientName,
      redirectUris,
      grantTypes: grantTypes.length > 0 ? grantTypes : ['authorization_code'],
      responseTypes: responseTypes.length > 0 ? responseTypes : ['code'],
      tokenEndpointAuthMethod,
      scope,
      createdAt: Date.now(),
    };

    this.clients.set(clientId, client);
    this.saveState();

    return {
      client_id: clientId,
      ...(plainSecret ? { client_secret: plainSecret, client_secret_expires_at: 0 } : {}),
      client_id_issued_at: issuedAt,
      client_name: clientName,
      redirect_uris: redirectUris,
      grant_types: client.grantTypes,
      response_types: client.responseTypes,
      token_endpoint_auth_method: tokenEndpointAuthMethod,
      scope,
    };
  }

  public getClient(clientId: string): OAuthRegisteredClient | null {
    return this.clients.get(clientId) ?? null;
  }

  public validateAuthorizationRequest(params: {
    clientId: string;
    redirectUri: string;
    responseType: string;
    codeChallenge?: string;
    codeChallengeMethod?: string;
  }): { valid: true; clientName: string } | { valid: false; error: string } {
    if (params.responseType !== 'code') {
      return { valid: false, error: 'Unsupported response_type (expected "code").' };
    }
    if (!params.redirectUri || !isValidOAuthRedirectUri(params.redirectUri)) {
      return { valid: false, error: 'Invalid or missing redirect_uri.' };
    }
    const trimmedClientId = typeof params.clientId === 'string' ? params.clientId.trim() : '';
    if (!trimmedClientId || trimmedClientId.length > 512) {
      return { valid: false, error: 'Missing or invalid client_id.' };
    }

    if (
      params.codeChallenge &&
      params.codeChallengeMethod &&
      params.codeChallengeMethod !== 'S256' &&
      params.codeChallengeMethod !== 'plain'
    ) {
      return { valid: false, error: 'Unsupported code_challenge_method (expected S256).' };
    }

    let client = this.clients.get(trimmedClientId);
    if (!client) {
      // Recover public PKCE S256 clients for trusted MCP connectors across server restarts / cold starts
      const hasStrongPkce =
        typeof params.codeChallenge === 'string' &&
        params.codeChallenge.trim().length >= 32 &&
        params.codeChallengeMethod === 'S256';
      if (!isTrustedMcpRedirectUri(params.redirectUri)) {
        return {
          valid: false,
          error: 'Unknown client_id. Please register via /oauth/register or re-add the connector.',
        };
      }
      if (!hasStrongPkce) {
        return {
          valid: false,
          error: 'Unknown client_id requires PKCE S256 (code_challenge and code_challenge_method=S256).',
        };
      }
      client = {
        clientId: trimmedClientId,
        clientSecretHash: null,
        clientName: inferClientNameFromRedirectUri(params.redirectUri, trimmedClientId),
        redirectUris: [params.redirectUri],
        grantTypes: ['authorization_code', 'refresh_token'],
        responseTypes: ['code'],
        tokenEndpointAuthMethod: 'none',
        scope: 'mcp:tools mcp:resources',
        createdAt: Date.now(),
      };
      this.clients.set(trimmedClientId, client);
      this.saveState();
      return { valid: true, clientName: client.clientName };
    }

    if (!matchesRegisteredRedirectUri(client.redirectUris, params.redirectUri)) {
      const canExpandTrustedConnector =
        isTrustedMcpRedirectUri(params.redirectUri) &&
        client.redirectUris.some(isTrustedMcpRedirectUri);
      if (canExpandTrustedConnector) {
        if (client.redirectUris.length < 32 && !client.redirectUris.includes(params.redirectUri)) {
          client.redirectUris.push(params.redirectUri);
          this.saveState();
        }
        return { valid: true, clientName: client.clientName };
      }
      return { valid: false, error: 'redirect_uri does not match the registered client redirect_uris.' };
    }
    return { valid: true, clientName: client.clientName };
  }

  public issueAuthorizationCode(params: {
    clientId: string;
    redirectUri: string;
    codeChallenge?: string;
    codeChallengeMethod?: string;
    workspaceId: string;
    scope?: string;
  }): string {
    this.pruneExpired();
    const code = `pm_code_${crypto.randomBytes(24).toString('hex')}`;
    const hashHex = sha256(code).toString('hex');
    this.authCodes.set(hashHex, {
      codeHash: sha256(code),
      clientId: params.clientId.trim(),
      redirectUri: params.redirectUri,
      codeChallenge: params.codeChallenge || '',
      codeChallengeMethod: params.codeChallengeMethod === 'plain' ? 'plain' : 'S256',
      workspaceId: params.workspaceId,
      scope: params.scope || 'mcp:tools mcp:resources',
      expiresAt: Date.now() + 5 * 60 * 1000,
    });
    this.saveState();
    return code;
  }

  private verifyClientCredentials(client: OAuthRegisteredClient, clientSecret?: string): boolean {
    if (!client.clientSecretHash) return true;
    if (!clientSecret) return false;
    return crypto.timingSafeEqual(sha256(clientSecret), client.clientSecretHash);
  }

  public exchangeCodeForTokens(params: {
    code: string;
    clientId?: string;
    clientSecret?: string;
    redirectUri?: string;
    codeVerifier?: string;
  }):
    | { ok: true; access_token: string; token_type: 'Bearer'; expires_in: number; refresh_token: string; scope: string; workspaceId: string }
    | { ok: false; error: string; error_description: string } {
    this.pruneExpired();
    const hashHex = sha256(params.code).toString('hex');
    const rec = this.authCodes.get(hashHex);
    if (!rec) {
      return { ok: false, error: 'invalid_grant', error_description: 'Authorization code is invalid or expired.' };
    }
    // Single-use code
    this.authCodes.delete(hashHex);
    this.saveState();

    if (rec.expiresAt <= Date.now()) {
      return { ok: false, error: 'invalid_grant', error_description: 'Authorization code expired.' };
    }
    if (params.clientId && params.clientId.trim() !== rec.clientId) {
      return { ok: false, error: 'invalid_client', error_description: 'client_id mismatch.' };
    }
    const client = this.clients.get(rec.clientId);
    if (!client || !this.verifyClientCredentials(client, params.clientSecret)) {
      return { ok: false, error: 'invalid_client', error_description: 'Invalid client credentials.' };
    }
    if (params.redirectUri && params.redirectUri !== rec.redirectUri) {
      return { ok: false, error: 'invalid_grant', error_description: 'redirect_uri mismatch.' };
    }

    if (rec.codeChallenge) {
      if (!params.codeVerifier) {
        return { ok: false, error: 'invalid_grant', error_description: 'Missing PKCE code_verifier.' };
      }
      const computed =
        rec.codeChallengeMethod === 'plain' ? params.codeVerifier : base64UrlSha256(params.codeVerifier);
      if (!safeEqualString(computed, rec.codeChallenge)) {
        return { ok: false, error: 'invalid_grant', error_description: 'PKCE code_verifier verification failed.' };
      }
    }

    return this.mintTokens(client.clientId, rec.workspaceId, rec.scope);
  }

  public exchangeRefreshToken(params: {
    refreshToken: string;
    clientId?: string;
    clientSecret?: string;
  }):
    | { ok: true; access_token: string; token_type: 'Bearer'; expires_in: number; refresh_token: string; scope: string; workspaceId: string }
    | { ok: false; error: string; error_description: string } {
    this.pruneExpired();
    const hashHex = sha256(params.refreshToken).toString('hex');
    const rec = this.refreshTokens.get(hashHex);
    if (!rec || rec.expiresAt <= Date.now()) {
      return { ok: false, error: 'invalid_grant', error_description: 'Refresh token is invalid or expired.' };
    }
    if (params.clientId && params.clientId.trim() !== rec.clientId) {
      return { ok: false, error: 'invalid_client', error_description: 'client_id mismatch.' };
    }
    const client = this.clients.get(rec.clientId);
    if (!client || !this.verifyClientCredentials(client, params.clientSecret)) {
      return { ok: false, error: 'invalid_client', error_description: 'Invalid client credentials.' };
    }
    this.refreshTokens.delete(hashHex);
    return this.mintTokens(rec.clientId, rec.workspaceId, rec.scope);
  }

  private mintTokens(clientId: string, workspaceId: string, scope: string) {
    const accessToken = `pm_oauth_${crypto.randomBytes(24).toString('hex')}`;
    const refreshToken = `pm_ref_${crypto.randomBytes(24).toString('hex')}`;
    const expiresIn = 3600;

    const accessHash = sha256(accessToken);
    this.accessTokens.set(accessHash.toString('hex'), {
      tokenHash: accessHash,
      clientId,
      workspaceId,
      scope,
      expiresAt: Date.now() + expiresIn * 1000,
    });

    const refreshHash = sha256(refreshToken);
    this.refreshTokens.set(refreshHash.toString('hex'), {
      tokenHash: refreshHash,
      clientId,
      workspaceId,
      scope,
      expiresAt: Date.now() + 30 * 24 * 3600 * 1000,
    });

    this.saveState();

    return {
      ok: true as const,
      access_token: accessToken,
      token_type: 'Bearer' as const,
      expires_in: expiresIn,
      refresh_token: refreshToken,
      scope,
      workspaceId,
    };
  }

  public verifyAccessToken(token: string): { workspaceId: string; clientId: string; scope: string } | null {
    if (!token || !token.startsWith('pm_oauth_')) return null;
    this.pruneExpired();
    const hashHex = sha256(token).toString('hex');
    const rec = this.accessTokens.get(hashHex);
    if (!rec || rec.expiresAt <= Date.now()) return null;
    if (!crypto.timingSafeEqual(sha256(token), rec.tokenHash)) return null;
    return { workspaceId: rec.workspaceId, clientId: rec.clientId, scope: rec.scope };
  }
}
