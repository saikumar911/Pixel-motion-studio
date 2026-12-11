import crypto from 'node:crypto';
import type { Response } from 'express';
import { createMcpProject } from './mcpEngine.ts';
import type { PixelMotionProject } from '../types/studio.ts';

export interface McpActivityEntry {
  id: string;
  timestamp: number;
  tool: string;
  summary: string;
}

export interface WorkspaceSession {
  id: string;
  tokenHash: Buffer;
  pairingCodeHash: Buffer;
  pairingCode: string;
  project: PixelMotionProject;
  activityLog: McpActivityEntry[];
  sseClients: Set<Response>;
  mcpSseClients: Set<Response>;
  updatedAt: number;
}

function hashToken(token: string): Buffer {
  return crypto.createHash('sha256').update(token, 'utf8').digest();
}

function safeEqualHashes(a: Buffer, b: Buffer): boolean {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function makePairingCode(): string {
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

export class WorkspaceManager {
  private readonly workspaces = new Map<string, WorkspaceSession>();
  private readonly maxWorkspaces = 200;

  private pruneIfNeeded(): void {
    if (this.workspaces.size < this.maxWorkspaces) return;
    let oldestKey: string | null = null;
    let oldestTime = Infinity;
    for (const [id, ws] of this.workspaces.entries()) {
      if (id === 'headless') continue;
      if (ws.sseClients.size === 0 && ws.updatedAt < oldestTime) {
        oldestTime = ws.updatedAt;
        oldestKey = id;
      }
    }
    if (oldestKey) {
      this.workspaces.delete(oldestKey);
    }
  }

  public createWorkspace(initialProject?: PixelMotionProject): {
    workspaceId: string;
    token: string;
    pairingCode: string;
    project: PixelMotionProject;
  } {
    this.pruneIfNeeded();
    const workspaceId = `ws_${crypto.randomBytes(6).toString('hex')}`;
    const token = `pm_mcp_${crypto.randomBytes(24).toString('hex')}`;
    const pairingCode = makePairingCode();
    const project = initialProject ?? createMcpProject({ name: 'PixelMotion MCP Workspace' });
    const session: WorkspaceSession = {
      id: workspaceId,
      tokenHash: hashToken(token),
      pairingCodeHash: hashToken(pairingCode),
      pairingCode,
      project,
      activityLog: [],
      sseClients: new Set(),
      mcpSseClients: new Set(),
      updatedAt: Date.now(),
    };
    this.workspaces.set(workspaceId, session);
    return { workspaceId, token, pairingCode, project };
  }

  public rotateWorkspaceToken(workspaceId: string): { token: string; pairingCode: string } | null {
    const ws = this.workspaces.get(workspaceId);
    if (!ws) return null;
    const token = `pm_mcp_${crypto.randomBytes(24).toString('hex')}`;
    const pairingCode = makePairingCode();
    ws.tokenHash = hashToken(token);
    ws.pairingCodeHash = hashToken(pairingCode);
    ws.pairingCode = pairingCode;
    ws.updatedAt = Date.now();
    return { token, pairingCode };
  }

  public getWorkspaceById(workspaceId: string): WorkspaceSession | null {
    return this.workspaces.get(workspaceId) ?? null;
  }

  public ensureWorkspaceById(workspaceId: string): WorkspaceSession {
    const existing = this.workspaces.get(workspaceId);
    if (existing) return existing;
    this.pruneIfNeeded();
    const token = `pm_mcp_${crypto.randomBytes(24).toString('hex')}`;
    const pairingCode = makePairingCode();
    const session: WorkspaceSession = {
      id: workspaceId,
      tokenHash: hashToken(token),
      pairingCodeHash: hashToken(pairingCode),
      pairingCode,
      project: createMcpProject({ name: 'PixelMotion MCP Workspace' }),
      activityLog: [],
      sseClients: new Set(),
      mcpSseClients: new Set(),
      updatedAt: Date.now(),
    };
    this.workspaces.set(workspaceId, session);
    return session;
  }

  public resolveWorkspaceByPairingOrToken(secretOrCode: string): WorkspaceSession | null {
    const cleaned = secretOrCode.trim();
    if (!cleaned) return null;
    // Try direct Bearer token first
    const byToken = this.authenticateToken(cleaned);
    if (byToken) return byToken;

    // Try 6-char pairing code
    const upperHash = hashToken(cleaned.toUpperCase());
    let matched: WorkspaceSession | null = null;
    for (const ws of this.workspaces.values()) {
      if (safeEqualHashes(upperHash, ws.pairingCodeHash)) {
        matched = ws;
      }
    }
    return matched;
  }

  public authenticateToken(token: string | null | undefined, requestedWorkspaceId?: string): WorkspaceSession | null {
    if (!token || typeof token !== 'string' || token.length < 12) return null;
    const providedHash = hashToken(token.trim());

    // Optional server-configured headless API key (via process.env.MCP_API_KEY)
    const envKey = process.env.MCP_API_KEY?.trim();
    if (envKey && envKey.length >= 12 && safeEqualHashes(providedHash, hashToken(envKey))) {
      let headless = this.workspaces.get('headless');
      if (!headless) {
        const pairingCode = makePairingCode();
        headless = {
          id: 'headless',
          tokenHash: hashToken(envKey),
          pairingCodeHash: hashToken(pairingCode),
          pairingCode,
          project: createMcpProject({ name: 'Headless MCP Studio' }),
          activityLog: [],
          sseClients: new Set(),
          mcpSseClients: new Set(),
          updatedAt: Date.now(),
        };
        this.workspaces.set('headless', headless);
      }
      if (!requestedWorkspaceId || requestedWorkspaceId === 'headless') {
        return headless;
      }
    }

    if (requestedWorkspaceId) {
      const ws = this.workspaces.get(requestedWorkspaceId);
      if (!ws) return null;
      return safeEqualHashes(providedHash, ws.tokenHash) ? ws : null;
    }

    // Lookup workspace by constant-time hash scan across active workspaces
    let matched: WorkspaceSession | null = null;
    for (const ws of this.workspaces.values()) {
      if (safeEqualHashes(providedHash, ws.tokenHash)) {
        matched = ws;
      }
    }
    return matched;
  }

  public updateProjectFromMcp(ws: WorkspaceSession, project: PixelMotionProject, summary: string, tool: string): void {
    ws.project = project;
    ws.updatedAt = Date.now();
    const entry: McpActivityEntry = {
      id: `act_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      tool,
      summary,
    };
    ws.activityLog = [entry, ...ws.activityLog].slice(0, 40);

    const payload = JSON.stringify({ project, activity: entry });
    for (const res of ws.sseClients) {
      try {
        res.write(`event: project_updated\ndata: ${payload}\n\n`);
      } catch {
        ws.sseClients.delete(res);
      }
    }
  }

  public recordActivityFromMcp(ws: WorkspaceSession, summary: string, tool: string): void {
    ws.updatedAt = Date.now();
    const entry: McpActivityEntry = {
      id: `act_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      tool,
      summary,
    };
    ws.activityLog = [entry, ...ws.activityLog].slice(0, 40);
    const payload = JSON.stringify({ activity: entry });
    for (const res of ws.sseClients) {
      try {
        res.write(`event: activity_logged\ndata: ${payload}\n\n`);
      } catch {
        ws.sseClients.delete(res);
      }
    }
  }

  public syncProjectFromBrowser(ws: WorkspaceSession, project: PixelMotionProject): void {
    ws.project = project;
    ws.updatedAt = Date.now();
  }

  public addBridgeSubscriber(ws: WorkspaceSession, res: Response): void {
    ws.sseClients.add(res);
    res.write(
      `event: init\ndata: ${JSON.stringify({
        workspaceId: ws.id,
        pairingCode: ws.pairingCode,
        activityLog: ws.activityLog,
      })}\n\n`
    );
  }

  public removeBridgeSubscriber(ws: WorkspaceSession, res: Response): void {
    ws.sseClients.delete(res);
  }
}
