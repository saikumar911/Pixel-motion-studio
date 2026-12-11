import React, { useEffect, useRef, useState } from 'react';
import { Box, Columns, Download, Layers, PanelLeft, PanelRight, PanelBottom, Plug, Redo2, Save, Undo2 } from 'lucide-react';
import { exportProjectFile } from '../engine/exporters';
import { loadAutosaveBackup } from '../engine/persistence';
import { useStudioStore } from '../store/useStudioStore';
import type { ComparisonMode, PixelMotionProject } from '../types/studio';

type MenuKey = 'file' | 'edit' | 'view' | 'object' | 'layer' | 'animation' | 'shader' | 'settings' | 'help';

export const TopMenuBar: React.FC = () => {
  const {
    project,
    past,
    future,
    workspaceMode,
    comparisonMode,
    selectedIds,
    leftPanelCollapsed,
    rightPanelCollapsed,
    timelineCollapsed,
    mcpConnected,
    setWorkspaceMode,
    setComparisonMode,
    setPanelLayout,
    setModal,
    setPendingImportFiles,
    saveCurrentProject,
    closeProject,
    openProject,
    undo,
    redo,
    copySelectedObjects,
    pasteClipboardObjects,
    duplicateSelectedObjects,
    deleteSelectedObjects,
    selectAll,
    centerCanvas,
    updateProjectSettings,
    addSceneNode,
    groupSelectedObjects,
    convertSelectedImageToMesh,
    createAnimation,
    updateObjectShader,
    preferences,
    updatePreferences,
    setToast,
  } = useStudioStore();

  const [openMenu, setOpenMenu] = useState<MenuKey | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const fileOpenInputRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', onDocClick);
    return () => window.removeEventListener('mousedown', onDocClick);
  }, []);

  if (!project) return null;

  const selectedObj = project.objects[selectedIds[0]];

  const closeAnd = (fn: () => void) => () => {
    setOpenMenu(null);
    fn();
  };

  const renderMenuItems = (key: MenuKey) => {
    switch (key) {
      case 'file':
        return (
          <>
            <MenuItem label="New Project..." shortcut="Ctrl+N" onClick={closeAnd(() => setModal('newProjectOpen', true))} />
            <MenuItem label="Open .pixelmotion / .pixemotion..." onClick={closeAnd(() => fileOpenInputRef.current?.click())} />
            <MenuItem label="Import Image / GIF / 3D..." onClick={closeAnd(() => importInputRef.current?.click())} />
            <MenuDivider />
            <MenuItem label="Save Project" shortcut="Ctrl+S" onClick={closeAnd(() => saveCurrentProject())} />
            <MenuItem label="Save As (.pixelmotion)" onClick={closeAnd(() => exportProjectFile(project, 'pixelmotion'))} />
            <MenuItem label="Save As (.pixemotion)" onClick={closeAnd(() => exportProjectFile(project, 'pixemotion'))} />
            <MenuItem label="Export Assets..." shortcut="Ctrl+E" onClick={closeAnd(() => setModal('exportOpen', true))} />
            <MenuDivider />
            <MenuItem
              label="Recover Autosave Backup"
              onClick={closeAnd(async () => {
                const b = await loadAutosaveBackup();
                if (b) openProject(b.project);
                else setToast('No autosave snapshot available.');
              })}
            />
            <MenuItem label="Close Project (Home)" onClick={closeAnd(closeProject)} />
          </>
        );
      case 'edit':
        return (
          <>
            <MenuItem label="Undo" shortcut="Ctrl+Z" disabled={past.length === 0} onClick={closeAnd(undo)} />
            <MenuItem label="Redo" shortcut="Ctrl+Shift+Z" disabled={future.length === 0} onClick={closeAnd(redo)} />
            <MenuDivider />
            <MenuItem
              label="Cut"
              shortcut="Ctrl+X"
              disabled={selectedIds.length === 0}
              onClick={closeAnd(() => {
                copySelectedObjects();
                deleteSelectedObjects();
              })}
            />
            <MenuItem label="Copy" shortcut="Ctrl+C" disabled={selectedIds.length === 0} onClick={closeAnd(copySelectedObjects)} />
            <MenuItem label="Paste" shortcut="Ctrl+V" onClick={closeAnd(pasteClipboardObjects)} />
            <MenuItem label="Duplicate" shortcut="Ctrl+D" disabled={selectedIds.length === 0} onClick={closeAnd(duplicateSelectedObjects)} />
            <MenuItem label="Delete" shortcut="Del" disabled={selectedIds.length === 0} onClick={closeAnd(deleteSelectedObjects)} />
            <MenuDivider />
            <MenuItem label="Select All" shortcut="Ctrl+A" onClick={closeAnd(selectAll)} />
          </>
        );
      case 'view':
        return (
          <>
            <MenuItem label="Center & Fit Canvas" shortcut="Space+F" onClick={closeAnd(centerCanvas)} />
            <MenuItem
              label={`${project.settings.gridEnabled ? '✓ ' : ''}Show Grid`}
              onClick={closeAnd(() => updateProjectSettings({ gridEnabled: !project.settings.gridEnabled }))}
            />
            <MenuItem
              label={`${project.settings.showRulers ? '✓ ' : ''}Show Rulers`}
              onClick={closeAnd(() => updateProjectSettings({ showRulers: !project.settings.showRulers }))}
            />
            <MenuItem
              label={`${project.settings.showAxisGuides ? '✓ ' : ''}Show Axis Guides`}
              onClick={closeAnd(() => updateProjectSettings({ showAxisGuides: !project.settings.showAxisGuides }))}
            />
            <MenuItem
              label={`${project.settings.pixelSnap ? '✓ ' : ''}Pixel Snapping`}
              onClick={closeAnd(() => updateProjectSettings({ pixelSnap: !project.settings.pixelSnap }))}
            />
            <MenuItem
              label={`${project.settings.snapToGrid ? '✓ ' : ''}Snap to Grid`}
              onClick={closeAnd(() => updateProjectSettings({ snapToGrid: !project.settings.snapToGrid }))}
            />
            <MenuDivider />
            <MenuItem label="Comparison: Edited" onClick={closeAnd(() => setComparisonMode('edited'))} />
            <MenuItem label="Comparison: Original" onClick={closeAnd(() => setComparisonMode('original'))} />
            <MenuItem label="Comparison: Side-by-Side" onClick={closeAnd(() => setComparisonMode('side-by-side'))} />
            <MenuItem label="Comparison: Split Slider" onClick={closeAnd(() => setComparisonMode('split'))} />
          </>
        );
      case 'object':
        return (
          <>
            <MenuItem label="Add Pixel Image Sprite" onClick={closeAnd(() => addSceneNode('image'))} />
            <MenuItem label="Add Shape" onClick={closeAnd(() => addSceneNode('shape'))} />
            <MenuItem label="Add Gradient" onClick={closeAnd(() => addSceneNode('gradient'))} />
            <MenuItem label="Add Text" onClick={closeAnd(() => addSceneNode('text'))} />
            <MenuItem label="Add Bone" onClick={closeAnd(() => addSceneNode('bone'))} />
            <MenuItem label="Add 2D Light" onClick={closeAnd(() => addSceneNode('light2d'))} />
            <MenuItem label="Add Particle Emitter" onClick={closeAnd(() => addSceneNode('particle'))} />
            <MenuItem label="Add 2D Camera" onClick={closeAnd(() => addSceneNode('camera2d'))} />
            <MenuItem label="Add 3D Model" onClick={closeAnd(() => addSceneNode('model3d'))} />
            <MenuDivider />
            <MenuItem label="Group Selected" onClick={closeAnd(groupSelectedObjects)} />
            <MenuItem
              label="Convert Image to Deformable Mesh"
              disabled={!selectedObj || (selectedObj.kind !== 'image' && selectedObj.kind !== 'animated-image')}
              onClick={closeAnd(() => convertSelectedImageToMesh(4, 4))}
            />
          </>
        );
      case 'layer':
        return (
          <>
            <MenuItem label="New 2D Layer" onClick={closeAnd(() => addSceneNode('layer2d', null))} />
            <MenuItem label="New 3D Layer" onClick={closeAnd(() => addSceneNode('layer3d', null))} />
            <MenuItem label="Duplicate Selected" disabled={selectedIds.length === 0} onClick={closeAnd(duplicateSelectedObjects)} />
            <MenuItem label="Delete Selected" disabled={selectedIds.length === 0} onClick={closeAnd(deleteSelectedObjects)} />
          </>
        );
      case 'animation':
        return (
          <>
            <MenuItem label="New Animation Clip" onClick={closeAnd(() => createAnimation(`Anim ${project.animations.length + 1}`))} />
            <MenuItem label="Create Idle / Walk / Attack Set" onClick={closeAnd(() => {
              createAnimation('Run', 'Locomotion');
              createAnimation('Jump', 'Locomotion');
            })} />
          </>
        );
      case 'shader':
        return (
          <>
            <MenuItem
              label="Enable Pixel Shader on Selected"
              disabled={!selectedObj}
              onClick={closeAnd(() => selectedObj && updateObjectShader(selectedObj.id, { enabled: true }, true))}
            />
            <MenuItem
              label="Apply Bayer 4×4 Dithering + Indexation"
              disabled={!selectedObj}
              onClick={closeAnd(() =>
                selectedObj &&
                updateObjectShader(selectedObj.id, {
                  enabled: true,
                  ditheringEnabled: true,
                  ditherAlgorithm: 'bayer4',
                  indexationEnabled: true,
                }, true)
              )}
            />
            <MenuItem
              label="Apply Crisp Outer Outline"
              disabled={!selectedObj}
              onClick={closeAnd(() =>
                selectedObj &&
                updateObjectShader(selectedObj.id, {
                  enabled: true,
                  outlineEnabled: true,
                  outerOutline: true,
                }, true)
              )}
            />
            <MenuItem
              label="Reset Shader on Selected"
              disabled={!selectedObj}
              onClick={closeAnd(() => selectedObj && updateObjectShader(selectedObj.id, { enabled: false }, true))}
            />
          </>
        );
      case 'settings':
        return (
          <>
            <MenuItem
              label={`Theme: ${preferences.theme === 'dark' ? 'Switch to Light' : 'Switch to Dark'}`}
              onClick={closeAnd(() => updatePreferences({ theme: preferences.theme === 'dark' ? 'light' : 'dark' }))}
            />
            <MenuItem label="Application Preferences..." onClick={closeAnd(() => setModal('settingsOpen', true))} />
          </>
        );
      case 'help':
        return (
          <>
            <MenuItem label="Keyboard Shortcuts & Guide" onClick={closeAnd(() => setModal('helpOpen', true))} />
          </>
        );
    }
  };

  return (
    <header
      ref={menuRef}
      className="h-10 bg-[var(--pm-bg-panel)] border-b border-[var(--pm-border)] px-2 flex items-center justify-between gap-2 select-none shrink-0 z-30"
    >
      {/* Left: Brand & Menus */}
      <div className="flex items-center gap-0.5 min-w-0">
        <button
          type="button"
          onClick={closeProject}
          title="Return to Project Manager"
          className="flex items-center gap-1.5 pr-2 mr-0.5 border-r border-[var(--pm-border)] hover:text-[#8B79FF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span className="w-5 h-5 rounded bg-[#8B79FF] text-white text-[10px] font-bold flex items-center justify-center">
            PM
          </span>
          <span className="text-xs font-semibold hidden 2xl:inline">PixelMotion</span>
        </button>

        {(['file', 'edit', 'view', 'object', 'layer', 'animation', 'shader', 'settings', 'help'] as MenuKey[]).map((key) => (
          <div key={key} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === key ? null : key)}
              className={`px-1.5 py-1 rounded text-[11px] capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                openMenu === key
                  ? 'bg-[#8B79FF]/20 text-[#8B79FF]'
                  : 'text-[var(--pm-text-secondary)] hover:text-[var(--pm-text-primary)] hover:bg-[var(--pm-bg-secondary)]'
              }`}
            >
              {key}
            </button>
            {openMenu === key && (
              <div className="absolute left-0 top-full mt-1 w-60 bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] rounded-md shadow-xl py-1 z-50">
                {renderMenuItems(key)}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Center: Workspace Mode & Comparison */}
      <div className="flex items-center gap-2 shrink-0">
        <div className="flex items-center bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] rounded p-0.5">
          <button
            type="button"
            onClick={() => setWorkspaceMode('2d')}
            className={`px-2.5 py-0.5 rounded text-xs font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              workspaceMode === '2d' ? 'bg-[#8B79FF] text-white' : 'text-[var(--pm-text-secondary)] hover:text-[var(--pm-text-primary)]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            2D Viewport
          </button>
          <button
            type="button"
            onClick={() => setWorkspaceMode('3d')}
            className={`px-2.5 py-0.5 rounded text-xs font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              workspaceMode === '3d' ? 'bg-[#38C9B0] text-[#141414]' : 'text-[var(--pm-text-secondary)] hover:text-[var(--pm-text-primary)]'
            }`}
          >
            <Box className="w-3.5 h-3.5" />
            3D Studio
          </button>
        </div>

        {workspaceMode === '2d' && (
          <div className="hidden lg:flex items-center gap-1 bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] rounded px-1.5 py-0.5">
            <Columns className="w-3.5 h-3.5 text-[var(--pm-text-secondary)]" />
            <select
              aria-label="Comparison Mode"
              value={comparisonMode}
              onChange={(e) => setComparisonMode(e.target.value as ComparisonMode)}
              className="bg-transparent text-xs focus:outline-none cursor-pointer"
            >
              <option value="edited" className="bg-[var(--pm-bg-panel)]">Edited</option>
              <option value="original" className="bg-[var(--pm-bg-panel)]">Original</option>
              <option value="side-by-side" className="bg-[var(--pm-bg-panel)]">Side-by-Side</option>
              <option value="split" className="bg-[var(--pm-bg-panel)]">Split Compare</option>
            </select>
          </div>
        )}
      </div>

      {/* Right: Undo/Redo, Panel Toggles, Save, Export */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          aria-label="Undo"
          title="Undo (Ctrl+Z)"
          disabled={past.length === 0}
          onClick={undo}
          className="p-1.5 rounded hover:bg-[var(--pm-bg-secondary)] disabled:opacity-35 cursor-pointer"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          aria-label="Redo"
          title="Redo (Ctrl+Shift+Z)"
          disabled={future.length === 0}
          onClick={redo}
          className="p-1.5 rounded hover:bg-[var(--pm-bg-secondary)] disabled:opacity-35 cursor-pointer"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>

        <div className="h-4 w-px bg-[var(--pm-border)] mx-0.5" />

        <button
          type="button"
          aria-label="Toggle Left Panel"
          title="Toggle Scene & Layers Panel"
          onClick={() => setPanelLayout({ leftPanelCollapsed: !leftPanelCollapsed })}
          className={`p-1.5 rounded cursor-pointer ${!leftPanelCollapsed ? 'text-[#8B79FF] bg-[#8B79FF]/10' : 'text-[var(--pm-text-secondary)]'}`}
        >
          <PanelLeft className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          aria-label="Toggle Timeline Panel"
          title="Toggle Animation Timeline"
          onClick={() => setPanelLayout({ timelineCollapsed: !timelineCollapsed })}
          className={`p-1.5 rounded cursor-pointer ${!timelineCollapsed ? 'text-[#8B79FF] bg-[#8B79FF]/10' : 'text-[var(--pm-text-secondary)]'}`}
        >
          <PanelBottom className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          aria-label="Toggle Right Inspector"
          title="Toggle Properties Inspector"
          onClick={() => setPanelLayout({ rightPanelCollapsed: !rightPanelCollapsed })}
          className={`p-1.5 rounded cursor-pointer ${!rightPanelCollapsed ? 'text-[#8B79FF] bg-[#8B79FF]/10' : 'text-[var(--pm-text-secondary)]'}`}
        >
          <PanelRight className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          aria-label="MCP Connect"
          title="Connect Claude, ChatGPT, or Gemini via MCP"
          onClick={() => setModal('mcpModalOpen', true)}
          className="px-2.5 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] hover:border-[#38C9B0] text-xs font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
        >
          <span className={`w-1.5 h-1.5 rounded-full ${mcpConnected ? 'bg-[#38C9B0]' : 'bg-amber-400'}`} />
          <Plug className="w-3.5 h-3.5 text-[#38C9B0]" />
          <span className="hidden md:inline">MCP</span>
        </button>

        <button
          type="button"
          aria-label="Save Project"
          title="Save Project (Ctrl+S)"
          onClick={saveCurrentProject}
          className="px-2.5 py-1 rounded bg-[var(--pm-bg-secondary)] border border-[var(--pm-border)] hover:border-[#8B79FF] text-xs font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
        >
          <Save className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Save</span>
        </button>
        <button
          type="button"
          onClick={() => setModal('exportOpen', true)}
          className="px-3 py-1 rounded bg-[#8B79FF] hover:bg-[#7A66F5] text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Export
        </button>
      </div>

      <input
        ref={fileOpenInputRef}
        type="file"
        accept=".pixelmotion,.pixemotion,.json"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          try {
            const parsed = JSON.parse(await f.text()) as PixelMotionProject;
            if (parsed.settings && parsed.objects) openProject(parsed);
          } catch {
            setToast('Invalid .pixelmotion file');
          }
          e.target.value = '';
        }}
      />
      <input
        ref={importInputRef}
        type="file"
        multiple
        accept=".png,.jpg,.jpeg,.bmp,.webp,.svg,.gif,.ase,.aseprite,.glb,.gltf,.obj"
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          if (files.length > 0) {
            setPendingImportFiles(files);
            setModal('importWizardOpen', true);
          }
          e.target.value = '';
        }}
      />
    </header>
  );
};

const MenuItem: React.FC<{ label: string; shortcut?: string; disabled?: boolean; onClick: () => void }> = ({
  label,
  shortcut,
  disabled,
  onClick,
}) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    className="w-full px-3 py-1.5 text-left text-xs flex items-center justify-between gap-4 hover:bg-[#8B79FF]/20 hover:text-[var(--pm-text-primary)] disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
  >
    <span className="truncate">{label}</span>
    {shortcut && <span className="text-[10px] text-[var(--pm-text-secondary)] font-mono-tabular shrink-0">{shortcut}</span>}
  </button>
);

const MenuDivider: React.FC = () => <div className="my-1 border-t border-[var(--pm-border)]" />;
