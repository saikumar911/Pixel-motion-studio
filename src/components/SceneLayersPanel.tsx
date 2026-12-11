import React, { useState } from 'react';
import {
  Bone,
  Box,
  Camera,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Flame,
  Folder,
  Image as ImageIcon,
  Layers,
  Lock,
  Pencil,
  Plus,
  Shapes,
  Sun,
  Trash2,
  Type,
  Unlock,
} from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';
import type { SceneObject, SceneObjectKind } from '../types/studio';

function getKindIcon(kind: SceneObjectKind) {
  switch (kind) {
    case 'layer2d':
    case 'layer3d':
      return Layers;
    case 'container':
      return Folder;
    case 'image':
    case 'animated-image':
      return ImageIcon;
    case 'shape':
    case 'gradient':
      return Shapes;
    case 'text':
      return Type;
    case 'bone':
      return Bone;
    case 'light2d':
    case 'light3d':
      return Sun;
    case 'particle':
      return Flame;
    case 'camera2d':
    case 'camera3d':
      return Camera;
    case 'model3d':
      return Box;
  }
}

export const SceneLayersPanel: React.FC = () => {
  const {
    project,
    selectedIds,
    leftPanelWidth,
    leftPanelCollapsed,
    selectObjects,
    toggleObjectExpanded,
    toggleObjectVisible,
    toggleObjectLocked,
    addSceneNode,
    addDrawingLayerOnSelection,
    duplicateSelectedObjects,
    deleteSelectedObjects,
    renameObject,
    reparentObject,
    groupSelectedObjects,
  } = useStudioStore();

  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [dragId, setDragId] = useState<string | null>(null);

  if (!project || leftPanelCollapsed) return null;

  const renderNode = (id: string, depth: number) => {
    const obj: SceneObject | undefined = project.objects[id];
    if (!obj) return null;
    const Icon = getKindIcon(obj.kind);
    const isSelected = selectedIds.includes(id);
    const hasChildren = obj.childrenIds.length > 0;

    return (
      <div key={id}>
        <div
          draggable
          onDragStart={(e) => {
            setDragId(id);
            e.dataTransfer.setData('text/plain', id);
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const sourceId = dragId || e.dataTransfer.getData('text/plain');
            setDragId(null);
            if (!sourceId || sourceId === id) return;
            const canContain =
              obj.kind === 'layer2d' || obj.kind === 'layer3d' || obj.kind === 'container' || obj.kind === 'bone';
            if (canContain) {
              reparentObject(sourceId, id);
            } else {
              reparentObject(sourceId, obj.parentId);
            }
          }}
          onClick={(e) => selectObjects([id], e.shiftKey || e.metaKey || e.ctrlKey)}
          onDoubleClick={() => {
            setEditingId(id);
            setEditValue(obj.name);
          }}
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          className={`group h-7 pr-2 flex items-center justify-between gap-1 text-xs cursor-pointer border-b border-transparent ${
            isSelected
              ? 'bg-[#8B79FF]/20 text-[var(--pm-text-primary)]'
              : 'hover:bg-[var(--pm-bg-secondary)] text-[var(--pm-text-secondary)]'
          }`}
        >
          <div className="flex items-center gap-1 min-w-0 flex-1">
            {hasChildren ? (
              <button
                type="button"
                aria-label={obj.expanded ? `Collapse ${obj.name}` : `Expand ${obj.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleObjectExpanded(id);
                }}
                className="p-0.5 hover:text-[var(--pm-text-primary)] cursor-pointer"
              >
                {obj.expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              </button>
            ) : (
              <span className="w-4 shrink-0" />
            )}
            <Icon className={`w-3.5 h-3.5 shrink-0 ${obj.kind === 'bone' ? 'text-[#38C9B0]' : isSelected ? 'text-[#8B79FF]' : ''}`} />
            {editingId === id ? (
              <input
                autoFocus
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
                onBlur={() => {
                  if (editValue.trim()) renameObject(id, editValue.trim());
                  setEditingId(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    if (editValue.trim()) renameObject(id, editValue.trim());
                    setEditingId(null);
                  } else if (e.key === 'Escape') {
                    setEditingId(null);
                  }
                }}
                className="flex-1 min-w-0 px-1 bg-[var(--pm-bg-main)] border border-[#8B79FF] rounded text-xs text-[var(--pm-text-primary)]"
              />
            ) : (
              <span className={`truncate ${!obj.visible ? 'opacity-45 line-through' : ''}`}>{obj.name}</span>
            )}
          </div>

          <div className="flex items-center gap-0.5 shrink-0 opacity-70 group-hover:opacity-100">
            <button
              type="button"
              aria-label={obj.visible ? `Hide ${obj.name}` : `Show ${obj.name}`}
              onClick={(e) => {
                e.stopPropagation();
                toggleObjectVisible(id);
              }}
              className="p-1 rounded hover:bg-[var(--pm-bg-panel)] cursor-pointer"
            >
              {obj.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3 text-amber-400" />}
            </button>
            <button
              type="button"
              aria-label={obj.locked ? `Unlock ${obj.name}` : `Lock ${obj.name}`}
              onClick={(e) => {
                e.stopPropagation();
                toggleObjectLocked(id);
              }}
              className="p-1 rounded hover:bg-[var(--pm-bg-panel)] cursor-pointer"
            >
              {obj.locked ? <Lock className="w-3 h-3 text-amber-400" /> : <Unlock className="w-3 h-3" />}
            </button>
          </div>
        </div>

        {hasChildren && obj.expanded && obj.childrenIds.map((cid) => renderNode(cid, depth + 1))}
      </div>
    );
  };

  const addChoices: Array<{ kind: SceneObjectKind; label: string }> = [
    { kind: 'layer2d', label: '2D Layer' },
    { kind: 'layer3d', label: '3D Layer' },
    { kind: 'image', label: 'Pixel Sprite' },
    { kind: 'shape', label: 'Shape' },
    { kind: 'gradient', label: 'Gradient' },
    { kind: 'text', label: 'Text' },
    { kind: 'bone', label: 'Bone' },
    { kind: 'light2d', label: '2D Light' },
    { kind: 'particle', label: 'Particle Emitter' },
    { kind: 'camera2d', label: '2D Camera' },
    { kind: 'model3d', label: '3D Model' },
  ];

  return (
    <aside
      aria-label="Scene and Layers"
      style={{ width: `${leftPanelWidth}px` }}
      className="bg-[var(--pm-bg-panel)] border-r border-[var(--pm-border)] flex flex-col shrink-0 select-none relative z-10"
    >
      <div className="h-8 px-3 border-b border-[var(--pm-border)] flex items-center justify-between shrink-0">
        <span className="text-xs font-semibold">Scene & Layers</span>
        <div className="flex items-center gap-0.5 relative">
          <button
            type="button"
            aria-label="Add Scene Object or Layer"
            title="Add Object / Layer"
            onClick={() => setAddMenuOpen((v) => !v)}
            className="p-1 rounded hover:bg-[var(--pm-bg-secondary)] text-[#8B79FF] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Group Selected Objects"
            title="Group Selected"
            onClick={groupSelectedObjects}
            disabled={selectedIds.length === 0}
            className="p-1 rounded hover:bg-[var(--pm-bg-secondary)] disabled:opacity-35 cursor-pointer"
          >
            <Folder className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Duplicate Selected Objects"
            title="Duplicate Selected"
            onClick={duplicateSelectedObjects}
            disabled={selectedIds.length === 0}
            className="p-1 rounded hover:bg-[var(--pm-bg-secondary)] disabled:opacity-35 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Delete Selected Objects"
            title="Delete Selected"
            onClick={deleteSelectedObjects}
            disabled={selectedIds.length === 0}
            className="p-1 rounded hover:bg-[var(--pm-bg-secondary)] hover:text-red-400 disabled:opacity-35 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          {addMenuOpen && (
            <div className="absolute right-0 top-full mt-1 w-52 bg-[var(--pm-bg-panel)] border border-[var(--pm-border)] rounded-md shadow-xl py-1 z-50">
              <button
                type="button"
                onClick={() => {
                  addDrawingLayerOnSelection();
                  setAddMenuOpen(false);
                }}
                className="w-full px-3 py-2 text-left text-xs bg-[#38C9B0]/10 hover:bg-[#38C9B0]/25 text-[#38C9B0] font-medium border-b border-[var(--pm-border)] flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <Pencil className="w-3.5 h-3.5" />
                  + Draw (On Selected)
                </span>
                <span className="text-[10px] opacity-80">Paint</span>
              </button>
              {addChoices.map((c) => (
                <button
                  key={c.kind}
                  type="button"
                  onClick={() => {
                    addSceneNode(c.kind);
                    setAddMenuOpen(false);
                  }}
                  className="w-full px-3 py-1.5 text-left text-xs hover:bg-[#8B79FF]/20 cursor-pointer"
                >
                  + {c.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto py-1">
        {project.rootIds.map((rid) => renderNode(rid, 0))}
      </div>
    </aside>
  );
};
