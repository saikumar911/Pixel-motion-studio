import React, { useEffect, useRef } from 'react';
import { ExportModal } from './components/ExportModal';
import { HomeScreen } from './components/HomeScreen';
import { ImportWizardModal } from './components/ImportWizardModal';
import { InspectorPanel } from './components/InspectorPanel';
import { McpConnectModal } from './components/McpConnectModal';
import { NewProjectModal } from './components/NewProjectModal';
import { OAuthAuthorizePage } from './components/OAuthAuthorizePage';
import { SceneLayersPanel } from './components/SceneLayersPanel';
import { SettingsModal } from './components/SettingsModal';
import { StatusBar } from './components/StatusBar';
import { TimelinePanel } from './components/TimelinePanel';
import { ToolToolbar } from './components/ToolToolbar';
import { TopMenuBar } from './components/TopMenuBar';
import { Viewport2D } from './components/Viewport2D';
import { Viewport3D } from './components/Viewport3D';
import { saveAutosaveBackup } from './engine/persistence';
import { initMcpBridge } from './mcp/bridgeClient';
import { useStudioStore } from './store/useStudioStore';
import type { ToolId } from './types/studio';

export default function App() {
  const {
    screen,
    project,
    preferences,
    workspaceMode,
    leftPanelWidth,
    rightPanelWidth,
    timelineHeight,
    leftPanelCollapsed,
    rightPanelCollapsed,
    timelineCollapsed,
    toastMessage,
    loadExampleProject,
    setPanelLayout,
    undo,
    redo,
    saveCurrentProject,
    copySelectedObjects,
    pasteClipboardObjects,
    duplicateSelectedObjects,
    deleteSelectedObjects,
    selectAll,
    setActiveTool,
  } = useStudioStore();

  const resizingRef = useRef<null | { target: 'left' | 'right' | 'bottom'; startPos: number; startSize: number }>(null);

  // Apply theme class
  useEffect(() => {
    document.documentElement.classList.toggle('dark', preferences.theme === 'dark');
  }, [preferences.theme]);

  const isOAuthAuthorizeRoute = typeof window !== 'undefined' && window.location.pathname === '/oauth/authorize';

  // Support ?autostart=1, ?mcpImport=..., and initialize MCP live workspace bridge
  useEffect(() => {
    if (isOAuthAuthorizeRoute) return;
    const params = new URLSearchParams(window.location.search);
    const mcpImportId = params.get('mcpImport');
    const mcpImportToken = params.get('token') || params.get('dl');

    if (mcpImportId && mcpImportToken) {
      window.history.replaceState(null, '', window.location.pathname);
      void (async () => {
        try {
          const res = await fetch(
            `/api/mcp/downloads/${encodeURIComponent(mcpImportId)}?token=${encodeURIComponent(mcpImportToken)}&inline=1`
          );
          if (!res.ok) {
            useStudioStore.getState().setToast('MCP import link expired or invalid.');
            return;
          }
          const parsed = (await res.json()) as typeof project;
          if (parsed && parsed.settings && parsed.objects) {
            useStudioStore.getState().openProject(parsed);
            useStudioStore.getState().setToast(`Opened "${parsed.settings.name}" from MCP export`);
          }
        } catch {
          useStudioStore.getState().setToast('Failed to load MCP project export.');
        }
      })();
    } else if (params.get('autostart') === '1' && screen === 'home') {
      loadExampleProject('knight');
    }
    return initMcpBridge();
  }, [isOAuthAuthorizeRoute]);

  // Autosave backup timer
  useEffect(() => {
    if (!project || !preferences.autosaveEnabled) return;
    const ms = Math.max(5000, preferences.autosaveIntervalSec * 1000);
    const id = window.setInterval(() => {
      const current = useStudioStore.getState().project;
      if (current) saveAutosaveBackup(current);
    }, ms);
    return () => window.clearInterval(id);
  }, [Boolean(project), preferences.autosaveEnabled, preferences.autosaveIntervalSec]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      if (inInput) return;

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
        return;
      }
      if (mod && ((e.key.toLowerCase() === 'z' && e.shiftKey) || e.key.toLowerCase() === 'y')) {
        e.preventDefault();
        redo();
        return;
      }
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveCurrentProject();
        return;
      }
      if (mod && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        copySelectedObjects();
        return;
      }
      if (mod && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        pasteClipboardObjects();
        return;
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        duplicateSelectedObjects();
        return;
      }
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        selectAll();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        deleteSelectedObjects();
        return;
      }

      if (!mod && screen === 'editor') {
        const keyMap: Record<string, ToolId> = {
          v: 'select',
          g: 'move',
          r: 'rotate',
          s: 'scale',
          t: 'transform',
          b: 'pencil',
          e: 'eraser',
          f: 'bucket',
          i: 'eyedropper',
          m: e.shiftKey ? 'ellipse-select' : 'rect-select',
          l: 'line',
          u: 'rect',
          o: 'circle',
          p: e.shiftKey ? 'bezier-line' : 'bezier-shape',
          x: 'text',
          k: 'bone',
          j: 'mesh',
        };
        const mapped = keyMap[e.key.toLowerCase()];
        if (mapped) setActiveTool(mapped);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screen]);

  // Panel resize pointer listeners
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const r = resizingRef.current;
      if (!r) return;
      if (r.target === 'left') {
        setPanelLayout({ leftPanelWidth: Math.max(180, Math.min(440, r.startSize + (e.clientX - r.startPos))) });
      } else if (r.target === 'right') {
        setPanelLayout({ rightPanelWidth: Math.max(240, Math.min(480, r.startSize - (e.clientX - r.startPos))) });
      } else if (r.target === 'bottom') {
        setPanelLayout({ timelineHeight: Math.max(140, Math.min(420, r.startSize - (e.clientY - r.startPos))) });
      }
    };
    const onUp = () => {
      resizingRef.current = null;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  if (isOAuthAuthorizeRoute) {
    return <OAuthAuthorizePage />;
  }

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[var(--pm-bg-main)] text-[var(--pm-text-primary)]">
      {screen === 'home' || !project ? (
        <div className="flex-1 overflow-y-auto">
          <HomeScreen />
        </div>
      ) : (
        <>
          <TopMenuBar />
          <div className="flex-1 flex min-h-0 overflow-hidden">
            <ToolToolbar />

            <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
              {/* Top Main Workspace Row */}
              <div className="flex-1 flex min-h-0 overflow-hidden">
                <SceneLayersPanel />
                {!leftPanelCollapsed && (
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    onMouseDown={(e) => {
                      resizingRef.current = { target: 'left', startPos: e.clientX, startSize: leftPanelWidth };
                    }}
                    className="w-1 bg-transparent hover:bg-[#8B79FF]/50 cursor-col-resize shrink-0 z-20"
                  />
                )}

                {workspaceMode === '3d' ? (
                  <Viewport3D />
                ) : (
                  <Viewport2D />
                )}

                {!rightPanelCollapsed && (
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    onMouseDown={(e) => {
                      resizingRef.current = { target: 'right', startPos: e.clientX, startSize: rightPanelWidth };
                    }}
                    className="w-1 bg-transparent hover:bg-[#8B79FF]/50 cursor-col-resize shrink-0 z-20"
                  />
                )}
                <InspectorPanel />
              </div>

              {/* Bottom Resize Handle + Timeline */}
              {!timelineCollapsed && (
                <div
                  role="separator"
                  aria-orientation="horizontal"
                  onMouseDown={(e) => {
                    resizingRef.current = { target: 'bottom', startPos: e.clientY, startSize: timelineHeight };
                  }}
                  className="h-1 bg-transparent hover:bg-[#8B79FF]/50 cursor-row-resize shrink-0 z-20"
                />
              )}
              <TimelinePanel />
            </div>
          </div>
          <StatusBar />
        </>
      )}

      {/* Global Dialogs */}
      <NewProjectModal />
      <ImportWizardModal />
      <ExportModal />
      <SettingsModal />
      <McpConnectModal />

      {/* Quiet Toast Feedback */}
      {toastMessage && (
        <div className="fixed bottom-9 right-4 z-50 px-3.5 py-2 rounded bg-[var(--pm-bg-panel)] border border-[#8B79FF] text-xs shadow-xl">
          {toastMessage}
        </div>
      )}
    </div>
  );
}
