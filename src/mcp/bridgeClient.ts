import { useStudioStore } from '../store/useStudioStore';
import type { PixelMotionProject } from '../types/studio';

let bridgeInitialized = false;
let streamAbort: AbortController | null = null;
let syncTimer: number | null = null;
let lastSyncedUpdatedAt = 0;

function parseSseBlock(block: string): { event: string; data: string } | null {
  let event = 'message';
  const dataLines: string[] = [];
  for (const rawLine of block.split(/\r?\n/)) {
    if (!rawLine || rawLine.startsWith(':')) continue;
    if (rawLine.startsWith('event:')) {
      event = rawLine.slice(6).trim();
    } else if (rawLine.startsWith('data:')) {
      dataLines.push(rawLine.slice(5).trimStart());
    }
  }
  if (dataLines.length === 0) return null;
  return { event, data: dataLines.join('\n') };
}

async function openAuthenticatedBridgeStream(workspaceId: string, token: string): Promise<void> {
  if (streamAbort) {
    streamAbort.abort();
  }
  const controller = new AbortController();
  streamAbort = controller;

  try {
    const res = await fetch(`/api/mcp/bridge/stream?workspaceId=${encodeURIComponent(workspaceId)}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'text/event-stream',
      },
      signal: controller.signal,
    });

    if (!res.ok || !res.body) {
      useStudioStore.getState().setMcpSession({ mcpConnected: false });
      return;
    }

    useStudioStore.getState().setMcpSession({ mcpConnected: true });

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (!controller.signal.aborted) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let sepIndex = buffer.indexOf('\n\n');
      while (sepIndex !== -1) {
        const block = buffer.slice(0, sepIndex);
        buffer = buffer.slice(sepIndex + 2);
        const parsed = parseSseBlock(block);
        if (parsed) {
          try {
            const payload = JSON.parse(parsed.data) as {
              pairingCode?: string;
              project?: PixelMotionProject;
              activity?: { id: string; timestamp: number; tool: string; summary: string };
              activityLog?: Array<{ id: string; timestamp: number; tool: string; summary: string }>;
            };
            if (parsed.event === 'init') {
              useStudioStore.getState().setMcpSession({
                ...(Array.isArray(payload.activityLog) ? { mcpActivityLog: payload.activityLog } : {}),
                ...(payload.pairingCode ? { mcpPairingCode: payload.pairingCode } : {}),
              });
            } else if (parsed.event === 'project_updated' && payload.project) {
              lastSyncedUpdatedAt = payload.project.settings.updatedAt;
              useStudioStore.getState().applyRemoteMcpProject(payload.project, payload.activity);
            } else if (parsed.event === 'activity_logged' && payload.activity) {
              const st = useStudioStore.getState();
              st.setMcpSession({
                mcpActivityLog: [
                  payload.activity,
                  ...st.mcpActivityLog.filter((a) => a.id !== payload.activity!.id),
                ].slice(0, 40),
              });
              st.setToast(`MCP: ${payload.activity.summary}`);
            }
          } catch {
            // Ignore malformed SSE payload
          }
        }
        sepIndex = buffer.indexOf('\n\n');
      }
    }
  } catch (err) {
    if ((err as Error).name !== 'AbortError') {
      useStudioStore.getState().setMcpSession({ mcpConnected: false });
      window.setTimeout(() => {
        const st = useStudioStore.getState();
        if (st.mcpWorkspaceId === workspaceId && st.mcpToken === token) {
          void openAuthenticatedBridgeStream(workspaceId, token);
        }
      }, 3000);
    }
  }
}

export async function createOrRefreshMcpSession(): Promise<{
  workspaceId: string;
  token: string;
  pairingCode: string;
} | null> {
  try {
    const currentProj = useStudioStore.getState().project;
    const res = await fetch('/api/mcp/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(currentProj ? { project: currentProj } : {}),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { workspaceId: string; token: string; pairingCode: string };
    useStudioStore.getState().setMcpSession({
      mcpWorkspaceId: data.workspaceId,
      mcpToken: data.token,
      mcpPairingCode: data.pairingCode,
      mcpConnected: true,
    });
    void openAuthenticatedBridgeStream(data.workspaceId, data.token);
    if (useStudioStore.getState().project) {
      window.setTimeout(() => void pushProjectStateToMcp(), 100);
    }
    return data;
  } catch {
    return null;
  }
}

export async function rotateMcpSessionToken(): Promise<string | null> {
  const st = useStudioStore.getState();
  if (!st.mcpWorkspaceId || !st.mcpToken) {
    const created = await createOrRefreshMcpSession();
    return created?.token ?? null;
  }
  try {
    const res = await fetch('/api/mcp/session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${st.mcpToken}`,
      },
      body: JSON.stringify({ workspaceId: st.mcpWorkspaceId, rotate: true }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { workspaceId: string; token: string; pairingCode: string };
    useStudioStore.getState().setMcpSession({
      mcpToken: data.token,
      mcpPairingCode: data.pairingCode,
    });
    void openAuthenticatedBridgeStream(data.workspaceId, data.token);
    return data.token;
  } catch {
    return null;
  }
}

export async function pushProjectStateToMcp(): Promise<void> {
  const st = useStudioStore.getState();
  if (!st.project || !st.mcpWorkspaceId || !st.mcpToken) return;
  try {
    await fetch('/api/mcp/bridge/state', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${st.mcpToken}`,
      },
      body: JSON.stringify({
        workspaceId: st.mcpWorkspaceId,
        project: st.project,
      }),
    });
  } catch {
    // Ignore transient network errors during background sync
  }
}

export function initMcpBridge(): () => void {
  if (!bridgeInitialized) {
    bridgeInitialized = true;
    void createOrRefreshMcpSession();

    // Same-origin tab pairing for /oauth/authorize popups (zero localStorage usage)
    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel('pixelmotion_mcp_pair');
      bc.onmessage = (ev: MessageEvent) => {
        if (ev.data?.type === 'REQUEST_ACTIVE_WORKSPACE') {
          const st = useStudioStore.getState();
          if (st.mcpWorkspaceId && st.mcpPairingCode) {
            bc.postMessage({
              type: 'ACTIVE_WORKSPACE_INFO',
              workspaceId: st.mcpWorkspaceId,
              pairingCode: st.mcpPairingCode,
              projectName: st.project?.settings.name || 'PixelMotion Studio',
            });
          }
        }
      };
    }

    useStudioStore.subscribe((state, prevState) => {
      if (!state.project || state.project === prevState.project) return;
      if (state.lastMcpMutationAt !== prevState.lastMcpMutationAt) return;
      if (state.project.settings.updatedAt === lastSyncedUpdatedAt) return;
      if (syncTimer) window.clearTimeout(syncTimer);
      syncTimer = window.setTimeout(() => {
        void pushProjectStateToMcp();
      }, 350);
    });
  }

  return () => {
    // Keep singleton bridge alive for SPA lifetime
  };
}
