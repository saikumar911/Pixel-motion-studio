import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, Eye, EyeOff, KeyRound, Plug, RefreshCw, Sparkles, Terminal, X } from 'lucide-react';
import { exportProjectFile } from '../engine/exporters';
import { createOrRefreshMcpSession, rotateMcpSessionToken } from '../mcp/bridgeClient';
import { useStudioStore } from '../store/useStudioStore';

type ClientTab = 'claude' | 'chatgpt' | 'gemini' | 'antigravity' | 'json';

export const McpConnectModal: React.FC = () => {
  const {
    mcpModalOpen,
    setModal,
    project,
    mcpConnected,
    mcpWorkspaceId,
    mcpToken,
    mcpPairingCode,
    mcpActivityLog,
    setToast,
  } = useStudioStore();

  const [activeTab, setActiveTab] = useState<ClientTab>('claude');
  const [showToken, setShowToken] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [oauthClient, setOauthClient] = useState<{ clientId: string; clientSecret: string } | null>(null);
  const [creatingClient, setCreatingClient] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://pixelmotion-studio.ai.studio';
  const mcpUrl = `${origin}/mcp`;
  const sseUrl = `${origin}/sse`;
  const tokenDisplay = mcpToken || 'Connecting...';
  const maskedToken = mcpToken ? `${mcpToken.slice(0, 10)}••••••••••••${mcpToken.slice(-4)}` : 'Connecting...';

  const configSnippets = useMemo(() => {
    const tokenVal = mcpToken || '<YOUR_WORKSPACE_TOKEN>';
    return {
      claude: [
        `Option A — Claude Web / Custom Connector (OAuth 2.1 + PKCE):`,
        `  1. Open Claude -> Settings -> Connectors -> Add custom connector`,
        `  2. Remote MCP server URL: ${mcpUrl}`,
        `  3. Leave Client ID / Secret blank (auto-registers via /oauth/register), OR generate a Client ID below`,
        `  4. When sign-in opens, confirm Pairing Code ${mcpPairingCode || '(auto-detected)'}`,
        `  5. Ask Claude to export .pixelmotion / .pixemotion, GIF, or Spritesheet ZIP to get direct download links!`,
        ``,
        `Option B — Claude Desktop (claude_desktop_config.json):`,
        JSON.stringify(
          {
            mcpServers: {
              'pixelmotion-studio': {
                command: 'npx',
                args: ['-y', 'mcp-remote', mcpUrl, '--header', `Authorization: Bearer ${tokenVal}`],
              },
            },
          },
          null,
          2
        ),
      ].join('\n'),
      chatgpt: [
        `Option A — ChatGPT Custom Connector (OAuth 2.1 + PKCE):`,
        `  1. Open ChatGPT -> Settings -> Apps & Connectors (Developer Mode) -> Create`,
        `  2. MCP Server URL: ${mcpUrl}`,
        `  3. Authentication: OAuth (auto-discovers /.well-known/oauth-authorization-server)`,
        `  4. Approve with Pairing Code ${mcpPairingCode || '(auto-detected)'}`,
        ``,
        `Option B — Direct Bearer Token Auth:`,
        `  Authorization: Bearer ${tokenVal}`,
      ].join('\n'),
      gemini: JSON.stringify(
        {
          mcpServers: {
            pixelmotion: {
              httpUrl: mcpUrl,
              headers: {
                Authorization: `Bearer ${tokenVal}`,
              },
            },
          },
        },
        null,
        2
      ),
      antigravity: JSON.stringify(
        {
          mcpServers: {
            'pixelmotion-studio': {
              serverUrl: mcpUrl,
              headers: {
                Authorization: `Bearer ${tokenVal}`,
              },
            },
          },
        },
        null,
        2
      ),
      json: JSON.stringify(
        {
          name: 'pixelmotion-studio',
          transport: 'streamable-http',
          url: mcpUrl,
          sseFallbackUrl: sseUrl,
          oauthDiscovery: `${origin}/.well-known/oauth-protected-resource`,
          headers: {
            Authorization: `Bearer ${tokenVal}`,
          },
        },
        null,
        2
      ),
    };
  }, [mcpUrl, sseUrl, origin, mcpToken, mcpPairingCode]);

  if (!mcpModalOpen) return null;

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setToast('Copied to clipboard');
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      setToast('Copy failed — please select and copy manually.');
    }
  };

  const handleGenerateOAuthClient = async () => {
    let token = mcpToken;
    if (!token) {
      const created = await createOrRefreshMcpSession();
      token = created?.token ?? null;
    }
    if (!token) return;
    setCreatingClient(true);
    try {
      const res = await fetch('/api/oauth/clients', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ client_name: 'PixelMotion Custom Connector' }),
      });
      if (res.ok) {
        const data = (await res.json()) as { client_id: string; client_secret?: string };
        setOauthClient({ clientId: data.client_id, clientSecret: data.client_secret || '' });
      }
    } finally {
      setCreatingClient(false);
    }
  };

  const handleVerifyEndpoint = async () => {
    if (!mcpToken) {
      await createOrRefreshMcpSession();
    }
    const token = useStudioStore.getState().mcpToken;
    if (!token) {
      setTestResult('Failed to establish workspace session.');
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const [mcpRes, oauthRes] = await Promise.all([
        fetch('/mcp', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
        }),
        fetch('/.well-known/oauth-authorization-server'),
      ]);
      const data = (await mcpRes.json()) as { result?: { tools?: Array<{ name: string }> }; error?: { message: string } };
      const oauthData = (await oauthRes.json()) as { registration_endpoint?: string };
      if (mcpRes.ok && data.result?.tools && oauthRes.ok && oauthData.registration_endpoint) {
        setTestResult(`Verified: ${data.result.tools.length} MCP tools + OAuth 2.1 DCR live on /mcp`);
      } else {
        setTestResult(data.error?.message || `HTTP ${mcpRes.status}`);
      }
    } catch (err) {
      setTestResult(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Connect AI Clients via MCP"
        className="w-full max-w-2xl bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] rounded-lg shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[var(--pm-border)] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded bg-[#8B79FF]/20 border border-[#8B79FF]/50 flex items-center justify-center text-[#8B79FF]">
              <Plug className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">Remote MCP Server (Claude · ChatGPT · Gemini)</h2>
              <p className="text-[11px] text-[var(--pm-text-secondary)]">
                Supports OAuth 2.1 + PKCE + Dynamic Client Registration and direct Bearer Token auth.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close MCP Dialog"
            onClick={() => setModal('mcpModalOpen', false)}
            className="p-1 rounded hover:bg-[var(--pm-bg-secondary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex flex-col gap-3.5 text-xs">
          {/* Status + Pairing Code */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)]">
            <div className="flex items-center gap-2">
              <span className={`w-2.5 h-2.5 rounded-full ${mcpConnected ? 'bg-[#38C9B0]' : 'bg-amber-400'}`} />
              <span className="font-medium">
                {mcpConnected ? 'Live Studio Bridge Connected' : 'Connecting Studio Bridge...'}
              </span>
              {mcpWorkspaceId && (
                <span className="text-[11px] font-mono-tabular text-[var(--pm-text-secondary)]">
                  ({mcpWorkspaceId})
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleVerifyEndpoint}
                disabled={testing}
                className="px-2.5 py-1 rounded bg-[#38C9B0]/15 border border-[#38C9B0]/50 text-[#38C9B0] hover:bg-[#38C9B0]/25 font-medium flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Sparkles className="w-3 h-3" />
                {testing ? 'Checking...' : 'Verify MCP Endpoint'}
              </button>
              <button
                type="button"
                onClick={() => rotateMcpSessionToken()}
                title="Generate a fresh Bearer token and Pairing Code"
                className="px-2.5 py-1 rounded bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] hover:border-[#8B79FF] flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                Rotate Token
              </button>
            </div>
          </div>

          {testResult && (
            <div className="px-3 py-2 rounded bg-[#38C9B0]/10 border border-[#38C9B0]/40 text-[#38C9B0] text-[11px] font-medium">
              {testResult}
            </div>
          )}

          {/* Endpoints & OAuth Pairing Code */}
          <div className="grid grid-cols-1 gap-2">
            <div className="flex items-center justify-between gap-2 p-2.5 rounded bg-[var(--pm-bg-main)] border border-[var(--pm-border)]">
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-wider text-[var(--pm-text-secondary)]">
                  MCP Connector URL (Streamable HTTP + OAuth 2.1)
                </div>
                <div className="font-mono-tabular truncate text-[var(--pm-text-primary)]">{mcpUrl}</div>
              </div>
              <button
                type="button"
                onClick={() => copyText('mcpUrl', mcpUrl)}
                className="px-2.5 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] hover:border-[#8B79FF] flex items-center gap-1 shrink-0 cursor-pointer"
              >
                {copiedKey === 'mcpUrl' ? <Check className="w-3 h-3 text-[#38C9B0]" /> : <Copy className="w-3 h-3" />}
                Copy
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              <div className="flex items-center justify-between gap-2 p-2.5 rounded bg-[var(--pm-bg-main)] border border-[var(--pm-border)]">
                <div className="min-w-0">
                  <div className="text-[10px] uppercase tracking-wider text-[var(--pm-text-secondary)]">
                    OAuth Pairing Code (For Sign-In Popup)
                  </div>
                  <div className="font-mono-tabular font-semibold tracking-widest text-[#38C9B0]">
                    {mcpPairingCode || '......'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => mcpPairingCode && copyText('pairCode', mcpPairingCode)}
                  className="px-2.5 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] hover:border-[#38C9B0] flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {copiedKey === 'pairCode' ? <Check className="w-3 h-3 text-[#38C9B0]" /> : <Copy className="w-3 h-3" />}
                  Copy
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 p-2.5 rounded bg-[var(--pm-bg-main)] border border-[var(--pm-border)]">
                <div className="min-w-0">
                  <div className="text-[10px] uppercase tracking-wider text-[var(--pm-text-secondary)]">
                    Legacy SSE Endpoint (Fallback)
                  </div>
                  <div className="font-mono-tabular truncate text-[var(--pm-text-primary)]">{sseUrl}</div>
                </div>
                <button
                  type="button"
                  onClick={() => copyText('sseUrl', sseUrl)}
                  className="px-2.5 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] hover:border-[#8B79FF] flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {copiedKey === 'sseUrl' ? <Check className="w-3 h-3 text-[#38C9B0]" /> : <Copy className="w-3 h-3" />}
                  Copy
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 p-2.5 rounded bg-[var(--pm-bg-main)] border border-[var(--pm-border)]">
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-wider text-[var(--pm-text-secondary)]">
                  Direct Bearer Token (CLI / Gemini / Header Auth)
                </div>
                <div className="font-mono-tabular truncate text-[#8B79FF]">
                  {showToken ? tokenDisplay : maskedToken}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  aria-label={showToken ? 'Hide Token' : 'Reveal Token'}
                  onClick={() => setShowToken((v) => !v)}
                  className="p-1.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] hover:border-[#8B79FF] cursor-pointer"
                >
                  {showToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => mcpToken && copyText('token', mcpToken)}
                  className="px-2.5 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] hover:border-[#8B79FF] flex items-center gap-1 cursor-pointer"
                >
                  {copiedKey === 'token' ? <Check className="w-3 h-3 text-[#38C9B0]" /> : <Copy className="w-3 h-3" />}
                  Copy Token
                </button>
              </div>
            </div>
          </div>

          {/* Optional Pre-Registered OAuth Client ID & Secret */}
          <div className="p-2.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-[#8B79FF]" />
                Optional Static OAuth Client ID & Secret (Claude / ChatGPT Advanced Settings)
              </span>
              <button
                type="button"
                onClick={handleGenerateOAuthClient}
                disabled={creatingClient}
                className="px-2.5 py-1 rounded bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] hover:border-[#8B79FF] text-[11px] font-medium cursor-pointer"
              >
                {creatingClient ? 'Generating...' : oauthClient ? 'Regenerate Client ID' : 'Generate Client ID'}
              </button>
            </div>
            {oauthClient && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] font-mono-tabular">
                <div className="p-2 rounded bg-[var(--pm-bg-main)] border border-[var(--pm-border)] flex items-center justify-between gap-2">
                  <span className="truncate">ID: {oauthClient.clientId}</span>
                  <button
                    type="button"
                    onClick={() => copyText('cid', oauthClient.clientId)}
                    className="text-[#8B79FF] shrink-0 cursor-pointer"
                  >
                    {copiedKey === 'cid' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <div className="p-2 rounded bg-[var(--pm-bg-main)] border border-[var(--pm-border)] flex items-center justify-between gap-2">
                  <span className="truncate">Secret: {oauthClient.clientSecret}</span>
                  <button
                    type="button"
                    onClick={() => copyText('csec', oauthClient.clientSecret)}
                    className="text-[#8B79FF] shrink-0 cursor-pointer"
                  >
                    {copiedKey === 'csec' ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Client Setup Snippets */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <div className="flex flex-wrap items-center gap-1 bg-[var(--pm-bg-secondary)] p-0.5 rounded border border-[var(--pm-border)]">
                {(['claude', 'chatgpt', 'gemini', 'antigravity', 'json'] as ClientTab[]).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setActiveTab(tab)}
                    className={`px-3 py-1 rounded capitalize cursor-pointer ${
                      activeTab === tab ? 'bg-[#8B79FF] text-white font-medium' : 'text-[var(--pm-text-secondary)]'
                    }`}
                  >
                    {tab === 'json'
                      ? 'Generic JSON'
                      : tab === 'chatgpt'
                        ? 'ChatGPT'
                        : tab === 'antigravity'
                          ? 'Antigravity'
                          : tab}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => copyText('snippet', configSnippets[activeTab])}
                className="px-2.5 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] hover:border-[#8B79FF] flex items-center gap-1 cursor-pointer"
              >
                {copiedKey === 'snippet' ? <Check className="w-3 h-3 text-[#38C9B0]" /> : <Copy className="w-3 h-3" />}
                Copy Config
              </button>
            </div>

            {activeTab === 'antigravity' && (
              <p className="mb-1.5 text-[11px] text-[var(--pm-text-secondary)]">
                In Antigravity IDE: click <span className="text-[var(--pm-text-primary)] font-medium">···</span> (top of Agent panel) →{' '}
                <span className="text-[var(--pm-text-primary)] font-medium">MCP Servers</span> →{' '}
                <span className="text-[var(--pm-text-primary)] font-medium">Manage MCP Servers</span> →{' '}
                <span className="text-[var(--pm-text-primary)] font-medium">View raw config</span>, paste into{' '}
                <code className="text-[#38C9B0]">mcp_config.json</code>, and refresh. Uses <code className="text-[#38C9B0]">serverUrl</code>.
              </p>
            )}

            <pre className="p-3 rounded bg-[var(--pm-bg-main)] border border-[var(--pm-border)] text-[11px] font-mono-tabular overflow-x-auto text-[var(--pm-text-primary)] whitespace-pre-wrap">
              {configSnippets[activeTab]}
            </pre>
          </div>

          {/* Quick Local Download for Active Workspace */}
          {project && (
            <div className="p-2.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium">Download Active Studio Project:</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => exportProjectFile(project, 'pixelmotion')}
                  className="px-2.5 py-1 rounded bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] hover:border-[#8B79FF] flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3 h-3 text-[#8B79FF]" />
                  .pixelmotion
                </button>
                <button
                  type="button"
                  onClick={() => exportProjectFile(project, 'pixemotion')}
                  className="px-2.5 py-1 rounded bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] hover:border-[#38C9B0] flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3 h-3 text-[#38C9B0]" />
                  .pixemotion
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setModal('mcpModalOpen', false);
                    setModal('exportOpen', true);
                  }}
                  className="px-2.5 py-1 rounded bg-[#8B79FF] hover:bg-[#7A66F5] text-white font-medium flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  Export PNG / GIF / Sheet
                </button>
              </div>
            </div>
          )}

          {/* Live Activity */}
          <div className="border-t border-[var(--pm-border)] pt-3">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="font-semibold flex items-center gap-1.5 whitespace-nowrap">
                <Terminal className="w-3.5 h-3.5 text-[#38C9B0]" />
                Live MCP Activity Log ({mcpActivityLog.length})
              </span>
              <span className="text-[10px] text-[var(--pm-text-secondary)] truncate">
                15 tools · create_character, draw_pixel_sprite, export_project_file, export_asset...
              </span>
            </div>
            {mcpActivityLog.length === 0 ? (
              <div className="p-3 rounded bg-[var(--pm-bg-main)] border border-[var(--pm-border)] text-[var(--pm-text-secondary)] text-[11px]">
                No AI tool calls received in this workspace yet. Connect Claude, ChatGPT, or Gemini using the URL above.
              </div>
            ) : (
              <div className="max-h-32 overflow-y-auto flex flex-col gap-1.5">
                {mcpActivityLog.map((entry) => (
                  <div
                    key={entry.id}
                    className="px-2.5 py-1.5 rounded bg-[var(--pm-bg-main)] border border-[var(--pm-border)] flex items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-mono-tabular text-[#38C9B0] mr-2">{entry.tool}</span>
                      <span>{entry.summary}</span>
                    </div>
                    <span className="text-[10px] text-[var(--pm-text-secondary)] shrink-0 font-mono-tabular">
                      {new Date(entry.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
