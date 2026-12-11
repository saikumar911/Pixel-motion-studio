import React from 'react';
import { X } from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';

export const SettingsModal: React.FC = () => {
  const { settingsOpen, helpOpen, setModal, preferences, updatePreferences } = useStudioStore();

  if (!settingsOpen && !helpOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={helpOpen ? 'Keyboard Shortcuts and Guide' : 'Application Settings'}
        className="w-full max-w-md bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] rounded-lg shadow-2xl overflow-hidden text-xs"
      >
        <div className="px-5 py-3.5 border-b border-[var(--pm-border)] flex items-center justify-between">
          <h2 className="text-sm font-semibold">{helpOpen ? 'Keyboard Shortcuts & Workflow' : 'Application Settings'}</h2>
          <button
            type="button"
            onClick={() => setModal(helpOpen ? 'helpOpen' : 'settingsOpen', false)}
            className="p-1 rounded hover:bg-[var(--pm-bg-secondary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {helpOpen ? (
          <div className="p-5 flex flex-col gap-2">
            {[
              ['Ctrl + Z / Ctrl + Shift + Z', 'Undo / Redo'],
              ['Ctrl + S', 'Save Project to IndexedDB'],
              ['Ctrl + C / Ctrl + V / Ctrl + D', 'Copy / Paste / Duplicate'],
              ['Delete / Backspace', 'Delete Selected Object'],
              ['Ctrl + A', 'Select All Objects'],
              ['Space + Drag / Middle Drag', 'Pan Viewport'],
              ['Mouse Wheel', 'Zoom In / Out'],
              ['V / G / R / B / E / F / K / J', 'Select / Move / Rotate / Pencil / Eraser / Bucket / Bone / Mesh'],
            ].map(([k, desc]) => (
              <div key={k} className="flex items-center justify-between py-1 border-b border-[var(--pm-border)]/60">
                <span className="font-mono-tabular text-[#8B79FF]">{k}</span>
                <span className="text-[var(--pm-text-secondary)]">{desc}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <span>Interface Theme</span>
              <div className="flex items-center gap-1 bg-[var(--pm-bg-secondary)] p-0.5 rounded border border-[var(--pm-border)]">
                <button
                  type="button"
                  onClick={() => updatePreferences({ theme: 'dark' })}
                  className={`px-3 py-1 rounded cursor-pointer ${preferences.theme === 'dark' ? 'bg-[#8B79FF] text-white' : ''}`}
                >
                  Dark
                </button>
                <button
                  type="button"
                  onClick={() => updatePreferences({ theme: 'light' })}
                  className={`px-3 py-1 rounded cursor-pointer ${preferences.theme === 'light' ? 'bg-[#8B79FF] text-white' : ''}`}
                >
                  Light
                </button>
              </div>
            </div>

            <label className="flex items-center justify-between cursor-pointer">
              <span>Enable Autosave Recovery</span>
              <input
                type="checkbox"
                checked={preferences.autosaveEnabled}
                onChange={(e) => updatePreferences({ autosaveEnabled: e.target.checked })}
              />
            </label>

            <label className="flex items-center justify-between">
              <span>Autosave Interval (sec)</span>
              <input
                type="number"
                min={5}
                max={300}
                value={preferences.autosaveIntervalSec}
                onChange={(e) => updatePreferences({ autosaveIntervalSec: Math.max(5, Number(e.target.value) || 15) })}
                className="w-20 px-2 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] tabular-nums"
              />
            </label>

            <label className="flex items-center justify-between">
              <span>Default Animation FPS</span>
              <input
                type="number"
                min={1}
                max={60}
                value={preferences.defaultFps}
                onChange={(e) => updatePreferences({ defaultFps: Math.max(1, Number(e.target.value) || 12) })}
                className="w-20 px-2 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] tabular-nums"
              />
            </label>

            <label className="flex items-center justify-between">
              <span>Default Grid Size (px)</span>
              <input
                type="number"
                min={1}
                max={64}
                value={preferences.defaultGridSize}
                onChange={(e) => updatePreferences({ defaultGridSize: Math.max(1, Number(e.target.value) || 8) })}
                className="w-20 px-2 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] tabular-nums"
              />
            </label>
          </div>
        )}
      </div>
    </div>
  );
};
