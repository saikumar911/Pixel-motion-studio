import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { DownloadManager } from './src/mcp/downloadManager.ts';
import { handleMcpJsonRpc, type JsonRpcRequest, type JsonRpcResponse, type WorkspaceAccessor } from './src/mcp/mcpProtocol.ts';
import { OAuthManager } from './src/mcp/oauthManager.ts';
import { WorkspaceManager, type WorkspaceSession } from './src/mcp/workspaceManager.ts';
import type { PixelMotionProject } from './src/types/studio.ts';

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const workspaceManager = new WorkspaceManager();
const oauthManager = new OAuthManager({
  stateFilePath: path.join(os.tmpdir(), 'pixelmotion-oauth-state.json'),
});
const downloadManager = new DownloadManager();
const mcpSessions = new Map<string, { workspaceId: string; createdAt: number }>();
const legacySseSessions = new Map<string, { res: Response; workspaceId: string }>();

function getBaseOrigin(req: Request): string {
  const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'http').toString().split(',')[0].trim();
  const host = (req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`).toString().split(',')[0].trim();
  return `${proto}://${host}`;
}

function extractToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  const headerToken = req.headers['x-mcp-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim();
  }
  const queryToken = req.query.token;
  if (typeof queryToken === 'string' && queryToken.trim()) {
    return queryToken.trim();
  }
  return null;
}

function isAllowedSameOrigin(req: Request, origin: string): boolean {
  try {
    const parsedOrigin = new URL(origin);
    const hostHeader = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0].trim();
    if (hostHeader && parsedOrigin.host === hostHeader) return true;
    const appUrl = process.env.APP_URL?.trim();
    if (appUrl && appUrl !== 'MY_APP_URL') {
      const parsedAppUrl = new URL(appUrl);
      if (parsedOrigin.origin === parsedAppUrl.origin) return true;
    }
  } catch {
    return false;
  }
  return false;
}

const KNOWN_CONNECTOR_ORIGINS = new Set([
  'https://claude.ai',
  'https://claude.com',
  'https://chatgpt.com',
  'https://chat.openai.com',
  'https://platform.openai.com',
  'https://gemini.google.com',
  'https://aistudio.google.com',
]);

function applyCors(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  const isPublicOAuthPath =
    req.path.startsWith('/.well-known/') ||
    req.path === '/oauth/register' ||
    req.path === '/oauth/token';

  if (typeof origin === 'string') {
    if (isAllowedSameOrigin(req, origin) || KNOWN_CONNECTOR_ORIGINS.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-MCP-Token, Mcp-Session-Id, Mcp-Protocol-Version'
      );
      res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id, WWW-Authenticate');
    } else if (isPublicOAuthPath) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Mcp-Protocol-Version');
    }
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}

function authenticateMcpRequest(req: Request, res: Response): WorkspaceSession | null {
  const token = extractToken(req);
  const wsParam = typeof req.params.workspaceId === 'string' ? req.params.workspaceId : undefined;

  let session = workspaceManager.authenticateToken(token, wsParam);

  if (!session && token) {
    const oauthClaim = oauthManager.verifyAccessToken(token);
    if (oauthClaim && (!wsParam || wsParam === oauthClaim.workspaceId)) {
      session =
        workspaceManager.getWorkspaceById(oauthClaim.workspaceId) ??
        workspaceManager.ensureWorkspaceById(oauthClaim.workspaceId);
    }
  }

  if (!session) {
    const origin = getBaseOrigin(req);
    res.setHeader(
      'WWW-Authenticate',
      `Bearer realm="PixelMotion Studio MCP", resource_metadata="${origin}/.well-known/oauth-protected-resource", scope="mcp:tools mcp:resources"`
    );
    res.status(401).json({
      jsonrpc: '2.0',
      id: null,
      error: {
        code: -32001,
        message: 'Unauthorized: sign in via OAuth or provide a Workspace Bearer Token from PixelMotion Studio.',
      },
    });
    return null;
  }
  return session;
}

function createWorkspaceAccessor(req: Request, session: WorkspaceSession): WorkspaceAccessor {
  const origin = getBaseOrigin(req);
  return {
    getProject: () => session.project,
    setProject: (proj: PixelMotionProject, summary: string, toolName: string) => {
      workspaceManager.updateProjectFromMcp(session, proj, summary, toolName);
    },
    recordActivity: (summary: string, toolName: string) => {
      workspaceManager.recordActivityFromMcp(session, summary, toolName);
    },
    registerDownload: (params) =>
      downloadManager.registerDownload({
        ...params,
        baseOrigin: origin,
      }),
  };
}

async function handleMcpPost(req: Request, res: Response): Promise<void> {
  const session = authenticateMcpRequest(req, res);
  if (!session) return;

  const incomingSessionId = req.headers['mcp-session-id'];
  let sessionId = typeof incomingSessionId === 'string' && mcpSessions.has(incomingSessionId) ? incomingSessionId : '';
  if (!sessionId) {
    sessionId = crypto.randomUUID();
    mcpSessions.set(sessionId, { workspaceId: session.id, createdAt: Date.now() });
  }
  res.setHeader('Mcp-Session-Id', sessionId);

  const accessor = createWorkspaceAccessor(req, session);

  const body = req.body as JsonRpcRequest | JsonRpcRequest[] | undefined;
  if (!body || typeof body !== 'object') {
    res.status(400).json({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid JSON-RPC request body.' },
    });
    return;
  }

  const requests = Array.isArray(body) ? body : [body];
  const responses: JsonRpcResponse[] = [];
  for (const rpcReq of requests) {
    if (!rpcReq || typeof rpcReq.method !== 'string') {
      responses.push({
        jsonrpc: '2.0',
        id: rpcReq?.id ?? null,
        error: { code: -32600, message: 'Invalid JSON-RPC request object.' },
      });
      continue;
    }
    const rpcRes = await handleMcpJsonRpc(rpcReq, accessor);
    if (rpcRes) responses.push(rpcRes);
  }

  if (responses.length === 0) {
    res.status(202).end();
    return;
  }

  const payload = Array.isArray(body) ? responses : responses[0];
  const accept = (req.headers.accept || '').toString();
  const wantsSseOnly = accept.includes('text/event-stream') && !accept.includes('application/json');

  if (wantsSseOnly) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.write(`event: message\ndata: ${JSON.stringify(payload)}\n\n`);
    res.end();
    return;
  }

  res.status(200).json(payload);
}

function handleMcpGet(req: Request, res: Response): void {
  const session = authenticateMcpRequest(req, res);
  if (!session) return;

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  session.mcpSseClients.add(res);
  res.write(': connected to PixelMotion Studio MCP stream\n\n');

  const keepAlive = setInterval(() => {
    try {
      res.write(': keepalive\n\n');
    } catch {
      clearInterval(keepAlive);
      session.mcpSseClients.delete(res);
    }
  }, 20000);

  req.on('close', () => {
    clearInterval(keepAlive);
    session.mcpSseClients.delete(res);
  });
}

function handleMcpDelete(req: Request, res: Response): void {
  const session = authenticateMcpRequest(req, res);
  if (!session) return;
  const sid = req.headers['mcp-session-id'];
  if (typeof sid === 'string') {
    mcpSessions.delete(sid);
  }
  res.status(204).end();
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '16mb' }));
  app.use(express.urlencoded({ extended: false }));
  app.use(applyCors);

  // Health & discovery
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'PixelMotion Studio MCP',
      transports: ['streamable-http', 'sse'],
      oauth: ['pkce-s256', 'dynamic-client-registration'],
    });
  });

  // RFC 9728 OAuth 2.0 Protected Resource Metadata (root and path-suffixed)
  const sendProtectedResourceMetadata = (req: Request, res: Response) => {
    const origin = getBaseOrigin(req);
    const suffix = req.path.replace('/.well-known/oauth-protected-resource', '') || '/mcp';
    res.json({
      resource: `${origin}${suffix}`,
      authorization_servers: [origin],
      scopes_supported: ['mcp:tools', 'mcp:resources'],
      bearer_methods_supported: ['header'],
      resource_name: 'PixelMotion Studio MCP',
      resource_documentation: `${origin}/`,
    });
  };
  app.get('/.well-known/oauth-protected-resource', sendProtectedResourceMetadata);
  app.get('/.well-known/oauth-protected-resource/*', sendProtectedResourceMetadata);

  // RFC 8414 OAuth 2.0 Authorization Server Metadata (+ OpenID alias)
  const sendAuthServerMetadata = (req: Request, res: Response) => {
    const origin = getBaseOrigin(req);
    res.json({
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      scopes_supported: ['mcp:tools', 'mcp:resources'],
      response_types_supported: ['code'],
      response_modes_supported: ['query'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
      code_challenge_methods_supported: ['S256'],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
      service_documentation: `${origin}/`,
    });
  };
  app.get('/.well-known/oauth-authorization-server', sendAuthServerMetadata);
  app.get('/.well-known/oauth-authorization-server/*', sendAuthServerMetadata);
  app.get('/.well-known/openid-configuration', sendAuthServerMetadata);
  app.get('/.well-known/openid-configuration/*', sendAuthServerMetadata);

  // RFC 7591 Dynamic Client Registration
  app.post('/oauth/register', (req, res) => {
    try {
      const client = oauthManager.registerClient((req.body || {}) as Record<string, unknown>);
      res.status(201).json(client);
    } catch (err) {
      res.status(400).json({
        error: 'invalid_client_metadata',
        error_description: err instanceof Error ? err.message : 'Invalid client registration payload.',
      });
    }
  });

  // Optional static OAuth client generator for manual Client ID/Secret connectors
  app.post('/api/oauth/clients', (req, res) => {
    const authToken = extractToken(req);
    const session = workspaceManager.authenticateToken(authToken);
    if (!session) {
      res.status(401).json({ error: 'Valid workspace Bearer token required.' });
      return;
    }
    try {
      const body = (req.body || {}) as { redirect_uris?: string[]; client_name?: string };
      const redirectUris =
        Array.isArray(body.redirect_uris) && body.redirect_uris.length > 0
          ? body.redirect_uris
          : [
              'https://claude.ai/api/mcp/auth_callback',
              'https://claude.ai/api/mcp/callback',
              'https://claude.com/api/mcp/auth_callback',
              'https://chatgpt.com/connector_platform_oauth_redirect',
              'https://platform.openai.com/apps-manage/oauth',
              'http://localhost:3000/oauth/callback',
            ];
      const client = oauthManager.registerClient({
        client_name: body.client_name || 'PixelMotion Connector Client',
        redirect_uris: redirectUris,
        token_endpoint_auth_method: 'client_secret_post',
      });
      res.status(201).json(client);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create OAuth client.' });
    }
  });

  // OAuth Consent Validation & Approval (called by React /oauth/authorize page)
  app.get('/api/oauth/validate', (req, res) => {
    const clientId = typeof req.query.client_id === 'string' ? req.query.client_id : '';
    const redirectUri = typeof req.query.redirect_uri === 'string' ? req.query.redirect_uri : '';
    const responseType = typeof req.query.response_type === 'string' ? req.query.response_type : 'code';
    const codeChallenge = typeof req.query.code_challenge === 'string' ? req.query.code_challenge : '';
    const codeChallengeMethod = typeof req.query.code_challenge_method === 'string' ? req.query.code_challenge_method : 'S256';

    const check = oauthManager.validateAuthorizationRequest({
      clientId,
      redirectUri,
      responseType,
      codeChallenge,
      codeChallengeMethod,
    });
    if (!check.valid) {
      res.status(400).json({ valid: false, error: check.error });
      return;
    }
    res.json({ valid: true, clientName: check.clientName });
  });

  app.post('/api/oauth/approve', (req, res) => {
    const body = (req.body || {}) as {
      clientId?: string;
      redirectUri?: string;
      responseType?: string;
      codeChallenge?: string;
      codeChallengeMethod?: string;
      state?: string;
      scope?: string;
      pairingCode?: string;
    };

    const clientId = body.clientId || '';
    const redirectUri = body.redirectUri || '';
    const check = oauthManager.validateAuthorizationRequest({
      clientId,
      redirectUri,
      responseType: body.responseType || 'code',
      codeChallenge: body.codeChallenge,
      codeChallengeMethod: body.codeChallengeMethod,
    });
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }

    let targetWorkspace: WorkspaceSession | null = null;
    if (typeof body.pairingCode === 'string' && body.pairingCode.trim()) {
      targetWorkspace = workspaceManager.resolveWorkspaceByPairingOrToken(body.pairingCode.trim());
      if (!targetWorkspace) {
        res.status(400).json({ error: 'Invalid Pairing Code or Workspace Token. Check the MCP Connect modal or leave blank to create a new workspace.' });
        return;
      }
    } else {
      const created = workspaceManager.createWorkspace();
      targetWorkspace = workspaceManager.getWorkspaceById(created.workspaceId);
    }

    if (!targetWorkspace) {
      res.status(500).json({ error: 'Could not resolve workspace for authorization.' });
      return;
    }

    const code = oauthManager.issueAuthorizationCode({
      clientId,
      redirectUri,
      codeChallenge: body.codeChallenge,
      codeChallengeMethod: body.codeChallengeMethod,
      workspaceId: targetWorkspace.id,
      scope: body.scope,
    });

    const callbackUrl = new URL(redirectUri);
    callbackUrl.searchParams.set('code', code);
    if (body.state) callbackUrl.searchParams.set('state', body.state);
    callbackUrl.searchParams.set('iss', getBaseOrigin(req));

    res.json({
      redirectUrl: callbackUrl.toString(),
      workspaceId: targetWorkspace.id,
    });
  });

  // OAuth 2.1 Token Endpoint (authorization_code + PKCE + refresh_token)
  app.post('/oauth/token', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');

    const body = (req.body || {}) as Record<string, string | undefined>;
    let clientId = body.client_id;
    let clientSecret = body.client_secret;

    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('basic ')) {
      try {
        const decoded = Buffer.from(authHeader.slice(6).trim(), 'base64').toString('utf8');
        const colonIdx = decoded.indexOf(':');
        if (colonIdx !== -1) {
          clientId = decodeURIComponent(decoded.slice(0, colonIdx));
          clientSecret = decodeURIComponent(decoded.slice(colonIdx + 1));
        }
      } catch {
        // Ignore malformed basic auth header
      }
    }

    const grantType = body.grant_type;
    if (grantType === 'authorization_code') {
      const result = oauthManager.exchangeCodeForTokens({
        code: body.code || '',
        clientId,
        clientSecret,
        redirectUri: body.redirect_uri,
        codeVerifier: body.code_verifier,
      });
      if (!result.ok) {
        res.status(400).json({ error: result.error, error_description: result.error_description });
        return;
      }
      res.json({
        access_token: result.access_token,
        token_type: result.token_type,
        expires_in: result.expires_in,
        refresh_token: result.refresh_token,
        scope: result.scope,
      });
      return;
    }

    if (grantType === 'refresh_token') {
      const result = oauthManager.exchangeRefreshToken({
        refreshToken: body.refresh_token || '',
        clientId,
        clientSecret,
      });
      if (!result.ok) {
        res.status(400).json({ error: result.error, error_description: result.error_description });
        return;
      }
      res.json({
        access_token: result.access_token,
        token_type: result.token_type,
        expires_in: result.expires_in,
        refresh_token: result.refresh_token,
        scope: result.scope,
      });
      return;
    }

    res.status(400).json({
      error: 'unsupported_grant_type',
      error_description: 'Supported grant_type values: authorization_code, refresh_token.',
    });
  });

  // Browser <-> Server MCP Workspace pairing & live sync
  app.post('/api/mcp/session', (req, res) => {
    const body = (req.body || {}) as { workspaceId?: string; rotate?: boolean; project?: PixelMotionProject };
    if (body.rotate && body.workspaceId) {
      const existing = workspaceManager.authenticateToken(extractToken(req), body.workspaceId);
      if (!existing) {
        res.status(401).json({ error: 'Valid Bearer token required to rotate workspace token.' });
        return;
      }
      const rotated = workspaceManager.rotateWorkspaceToken(existing.id);
      if (!rotated) {
        res.status(404).json({ error: 'Workspace not found.' });
        return;
      }
      res.json({ workspaceId: existing.id, token: rotated.token, pairingCode: rotated.pairingCode });
      return;
    }

    const created = workspaceManager.createWorkspace(body.project);
    res.json({
      workspaceId: created.workspaceId,
      token: created.token,
      pairingCode: created.pairingCode,
    });
  });

  app.get('/api/mcp/bridge/stream', (req, res) => {
    const wsId = typeof req.query.workspaceId === 'string' ? req.query.workspaceId : undefined;
    const session = workspaceManager.authenticateToken(extractToken(req), wsId);
    if (!session) {
      res.status(401).json({ error: 'Unauthorized bridge stream.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    workspaceManager.addBridgeSubscriber(session, res);
    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        workspaceManager.removeBridgeSubscriber(session, res);
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(keepAlive);
      workspaceManager.removeBridgeSubscriber(session, res);
    });
  });

  app.post('/api/mcp/bridge/state', (req, res) => {
    const body = (req.body || {}) as { workspaceId?: string; project?: PixelMotionProject };
    const session = workspaceManager.authenticateToken(extractToken(req), body.workspaceId);
    if (!session) {
      res.status(401).json({ error: 'Unauthorized bridge state update.' });
      return;
    }
    if (!body.project || !body.project.settings || !body.project.objects) {
      res.status(400).json({ error: 'Invalid project payload.' });
      return;
    }
    workspaceManager.syncProjectFromBrowser(session, body.project);
    res.json({ ok: true, updatedAt: session.updatedAt });
  });

  // Token-signed MCP Export Download endpoints (PNG, GIF, Spritesheet ZIP, .pixelmotion/.pixemotion)
  app.get(['/api/mcp/downloads/:downloadId', '/api/mcp/downloads/:downloadId/:filename'], (req, res) => {
    const downloadId = typeof req.params.downloadId === 'string' ? req.params.downloadId : '';
    const token =
      typeof req.query.token === 'string'
        ? req.query.token
        : typeof req.query.dl === 'string'
        ? req.query.dl
        : '';

    const record = downloadManager.getDownload(downloadId, token);
    if (!record) {
      res.status(403).json({ error: 'Download link expired or invalid token.' });
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    if (req.query.inline === '1' && record.isProjectJson) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.status(200).send(record.data);
      return;
    }

    res.setHeader('Content-Type', record.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${record.filename}"`);
    res.status(200).send(record.data);
  });

  // Streamable HTTP MCP endpoints (Claude, ChatGPT, Gemini, Cursor)
  app.post('/mcp', (req, res) => {
    void handleMcpPost(req, res);
  });
  app.get('/mcp', handleMcpGet);
  app.delete('/mcp', handleMcpDelete);
  app.post('/mcp/w/:workspaceId', (req, res) => {
    void handleMcpPost(req, res);
  });
  app.get('/mcp/w/:workspaceId', handleMcpGet);
  app.delete('/mcp/w/:workspaceId', handleMcpDelete);

  // Legacy HTTP+SSE MCP transport (for SSE-only clients)
  app.get('/sse', (req, res) => {
    const session = authenticateMcpRequest(req, res);
    if (!session) return;

    const sseSessionId = crypto.randomUUID();
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    legacySseSessions.set(sseSessionId, { res, workspaceId: session.id });
    const endpointUrl = `/messages?sessionId=${encodeURIComponent(sseSessionId)}`;
    res.write(`event: endpoint\ndata: ${endpointUrl}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        legacySseSessions.delete(sseSessionId);
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(keepAlive);
      legacySseSessions.delete(sseSessionId);
    });
  });

  app.post('/messages', async (req, res) => {
    const session = authenticateMcpRequest(req, res);
    if (!session) return;

    const sseSessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId : '';
    const sseEntry = legacySseSessions.get(sseSessionId);
    if (!sseEntry || sseEntry.workspaceId !== session.id) {
      res.status(404).json({ error: 'SSE session not found or unauthorized.' });
      return;
    }

    const accessor = createWorkspaceAccessor(req, session);
    const rpcReq = req.body as JsonRpcRequest;
    const rpcRes = await handleMcpJsonRpc(rpcReq, accessor);
    if (rpcRes) {
      sseEntry.res.write(`event: message\ndata: ${JSON.stringify(rpcRes)}\n\n`);
    }
    res.status(202).end();
  });

  // Frontend Vite middleware in dev, static dist/ in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`PixelMotion Studio + MCP Server listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start PixelMotion Studio server:', err);
  process.exit(1);
});
