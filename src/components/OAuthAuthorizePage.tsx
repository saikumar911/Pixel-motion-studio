import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Layers, Plug, ShieldCheck, XCircle } from 'lucide-react';

export const OAuthAuthorizePage: React.FC = () => {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const clientId = params.get('client_id') || '';
  const redirectUri = params.get('redirect_uri') || '';
  const responseType = params.get('response_type') || 'code';
  const codeChallenge = params.get('code_challenge') || '';
  const codeChallengeMethod = params.get('code_challenge_method') || 'S256';
  const state = params.get('state') || '';
  const scope = params.get('scope') || 'mcp:tools mcp:resources';

  const [validating, setValidating] = useState(true);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [clientName, setClientName] = useState<string>('AI Assistant');
  const [pairingCode, setPairingCode] = useState('');
  const [detectedStudio, setDetectedStudio] = useState<{
    workspaceId: string;
    pairingCode: string;
    projectName: string;
  } | null>(null);
  const [pairMode, setPairMode] = useState<'pair' | 'new'>('pair');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    const validate = async () => {
      try {
        const res = await fetch(
          `/api/oauth/validate?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(
            redirectUri
          )}&response_type=${encodeURIComponent(responseType)}&code_challenge=${encodeURIComponent(
            codeChallenge
          )}&code_challenge_method=${encodeURIComponent(codeChallengeMethod)}`
        );
        const data = (await res.json()) as { valid?: boolean; clientName?: string; error?: string };
        if (!res.ok || !data.valid) {
          setValidationError(data.error || 'Invalid OAuth authorization request.');
        } else {
          setClientName(data.clientName || 'AI Assistant');
        }
      } catch {
        setValidationError('Could not reach PixelMotion Studio authorization server.');
      } finally {
        setValidating(false);
      }
    };
    void validate();
  }, [clientId, redirectUri, responseType, codeChallenge, codeChallengeMethod]);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const bc = new BroadcastChannel('pixelmotion_mcp_pair');
    bc.onmessage = (ev: MessageEvent) => {
      if (ev.data?.type === 'ACTIVE_WORKSPACE_INFO' && ev.data.pairingCode) {
        setDetectedStudio({
          workspaceId: String(ev.data.workspaceId || ''),
          pairingCode: String(ev.data.pairingCode),
          projectName: String(ev.data.projectName || 'PixelMotion Studio'),
        });
        setPairingCode((prev) => prev || String(ev.data.pairingCode));
        setPairMode('pair');
      }
    };
    bc.postMessage({ type: 'REQUEST_ACTIVE_WORKSPACE' });
    const t1 = window.setTimeout(() => bc.postMessage({ type: 'REQUEST_ACTIVE_WORKSPACE' }), 250);
    const t2 = window.setTimeout(() => bc.postMessage({ type: 'REQUEST_ACTIVE_WORKSPACE' }), 750);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      bc.close();
    };
  }, []);

  const isSafeRedirectUrl = (raw: string): boolean => {
    try {
      const u = new URL(raw);
      return (
        u.protocol === 'https:' ||
        (u.protocol === 'http:' &&
          (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]'))
      );
    } catch {
      return false;
    }
  };

  const handleApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch('/api/oauth/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId,
          redirectUri,
          responseType,
          codeChallenge,
          codeChallengeMethod,
          state,
          scope,
          pairingCode: pairMode === 'pair' ? pairingCode.trim() : '',
        }),
      });
      const data = (await res.json()) as { redirectUrl?: string; error?: string };
      if (!res.ok || !data.redirectUrl) {
        setSubmitError(data.error || 'Authorization failed.');
        setSubmitting(false);
        return;
      }
      if (!isSafeRedirectUrl(data.redirectUrl)) {
        setSubmitError('Blocked unsafe redirect URL.');
        setSubmitting(false);
        return;
      }
      window.location.assign(data.redirectUrl);
    } catch {
      setSubmitError('Network error while approving authorization.');
      setSubmitting(false);
    }
  };

  const handleDeny = () => {
    if (isSafeRedirectUrl(redirectUri)) {
      const target = new URL(redirectUri);
      target.searchParams.set('error', 'access_denied');
      if (state) target.searchParams.set('state', state);
      window.location.assign(target.toString());
    }
  };

  return (
    <div className="min-h-screen w-full bg-[var(--pm-bg-main)] text-[var(--pm-text-primary)] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] rounded-xl shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[var(--pm-border)] flex items-center gap-3">
          <div className="w-8 h-8 rounded bg-[#8B79FF] text-white font-bold text-sm flex items-center justify-center">
            PM
          </div>
          <div>
            <h1 className="text-sm font-semibold">Authorize PixelMotion Studio MCP</h1>
            <p className="text-[11px] text-[var(--pm-text-secondary)]">OAuth 2.1 + PKCE Workspace Pairing</p>
          </div>
        </div>

        <div className="p-6 text-xs">
          {validating ? (
            <div className="py-6 text-center text-[var(--pm-text-secondary)]">Validating OAuth client request...</div>
          ) : validationError ? (
            <div className="flex flex-col gap-3">
              <div className="p-3 rounded bg-red-500/10 border border-red-500/40 text-red-400 flex items-start gap-2">
                <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold mb-1">Cannot Complete Sign-In</div>
                  <div>{validationError}</div>
                </div>
              </div>
              <a
                href="/"
                className="px-4 py-2 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] text-center font-medium hover:border-[#8B79FF]"
              >
                Return to PixelMotion Studio
              </a>
            </div>
          ) : (
            <form onSubmit={handleApprove} className="flex flex-col gap-4">
              <div className="p-3.5 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] flex items-start gap-3">
                <Plug className="w-4 h-4 text-[#38C9B0] shrink-0 mt-0.5" />
                <div>
                  <div className="font-medium text-sm text-[var(--pm-text-primary)]">{clientName}</div>
                  <div className="text-[11px] text-[var(--pm-text-secondary)] mt-0.5">
                    wants permission to create pixel-art sprites, rigged characters, shaders, and timeline animations in PixelMotion Studio.
                  </div>
                </div>
              </div>

              {detectedStudio && (
                <div className="p-3 rounded bg-[#38C9B0]/10 border border-[#38C9B0]/40 text-[#38C9B0] flex items-center gap-2 text-[11px]">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    Active editor detected: <strong>{detectedStudio.projectName}</strong> ({detectedStudio.workspaceId})
                  </span>
                </div>
              )}

              <div className="flex flex-col gap-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="pairMode"
                    checked={pairMode === 'pair'}
                    onChange={() => setPairMode('pair')}
                  />
                  <span className="font-medium">Pair with open PixelMotion Studio tab</span>
                </label>

                {pairMode === 'pair' && (
                  <div className="pl-5 flex flex-col gap-1">
                    <label htmlFor="pairing-code-input" className="text-[11px] text-[var(--pm-text-secondary)]">
                      6-Character Pairing Code (from Studio → MCP dialog)
                    </label>
                    <input
                      id="pairing-code-input"
                      type="text"
                      value={pairingCode}
                      onChange={(e) => setPairingCode(e.target.value)}
                      placeholder="e.g. A7F3C9 (leave blank for new workspace)"
                      className="px-3 py-2 rounded bg-[var(--pm-bg-main)] border border-[var(--pm-border)] font-mono-tabular uppercase tracking-wider focus:outline-none focus:border-[#8B79FF]"
                    />
                  </div>
                )}

                <label className="flex items-center gap-2 cursor-pointer mt-1">
                  <input
                    type="radio"
                    name="pairMode"
                    checked={pairMode === 'new'}
                    onChange={() => setPairMode('new')}
                  />
                  <span className="font-medium flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-[#8B79FF]" />
                    Create fresh isolated workspace
                  </span>
                </label>
              </div>

              {submitError && (
                <div className="p-2.5 rounded bg-red-500/10 border border-red-500/40 text-red-400 text-[11px]">
                  {submitError}
                </div>
              )}

              <div className="flex items-center gap-2 pt-2 border-t border-[var(--pm-border)]">
                <button
                  type="button"
                  onClick={handleDeny}
                  className="flex-1 px-4 py-2 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] hover:border-red-400 font-medium cursor-pointer"
                >
                  Deny
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 px-4 py-2 rounded bg-[#8B79FF] hover:bg-[#7A66F5] text-white font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {submitting ? 'Authorizing...' : 'Authorize & Connect'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
