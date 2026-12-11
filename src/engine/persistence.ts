import type { AppPreferences, PaletteData, PixelMotionProject, PixelShaderSettings } from '../types/studio';

const DB_NAME = 'pixelmotion_studio_db';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';
const STORE_AUTOSAVE = 'autosave';
const STORE_PRESETS = 'presets';
const PREFS_KEY = 'pixelmotion_preferences_v1';

export interface SavedProjectMeta {
  id: string;
  name: string;
  type: string;
  width: number;
  height: number;
  updatedAt: number;
}

export const DEFAULT_PREFERENCES: AppPreferences = {
  theme: 'dark',
  autosaveEnabled: true,
  autosaveIntervalSec: 15,
  defaultFps: 12,
  defaultGridSize: 8,
  defaultPixelSnap: true,
};

export function loadPreferences(): AppPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    return { ...DEFAULT_PREFERENCES, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(prefs: AppPreferences): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota
  }
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'settings.id' });
      }
      if (!db.objectStoreNames.contains(STORE_AUTOSAVE)) {
        db.createObjectStore(STORE_AUTOSAVE, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_PRESETS)) {
        db.createObjectStore(STORE_PRESETS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveProjectToDB(project: PixelMotionProject): Promise<void> {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_PROJECTS, 'readwrite');
    tx.objectStore(STORE_PROJECTS).put({
      ...project,
      settings: { ...project.settings, updatedAt: Date.now() },
    });
    await new Promise<void>((res, rej) => {
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch {
    // ignore in restricted environments
  }
}

export async function listProjectsFromDB(): Promise<SavedProjectMeta[]> {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_PROJECTS, 'readonly');
    const store = tx.objectStore(STORE_PROJECTS);
    const items = await new Promise<PixelMotionProject[]>((res, rej) => {
      const req = store.getAll();
      req.onsuccess = () => res(req.result || []);
      req.onerror = () => rej(req.error);
    });
    return items
      .map((p) => ({
        id: p.settings.id,
        name: p.settings.name,
        type: p.settings.type,
        width: p.settings.width,
        height: p.settings.height,
        updatedAt: p.settings.updatedAt,
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function loadProjectFromDB(id: string): Promise<PixelMotionProject | null> {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_PROJECTS, 'readonly');
    const req = tx.objectStore(STORE_PROJECTS).get(id);
    return await new Promise<PixelMotionProject | null>((res, rej) => {
      req.onsuccess = () => res(req.result || null);
      req.onerror = () => rej(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteProjectFromDB(id: string): Promise<void> {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_PROJECTS, 'readwrite');
    tx.objectStore(STORE_PROJECTS).delete(id);
  } catch {
    // ignore
  }
}

export async function saveAutosaveBackup(project: PixelMotionProject): Promise<void> {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_AUTOSAVE, 'readwrite');
    tx.objectStore(STORE_AUTOSAVE).put({ key: 'latest', savedAt: Date.now(), project });
  } catch {
    // ignore
  }
}

export async function loadAutosaveBackup(): Promise<{ savedAt: number; project: PixelMotionProject } | null> {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_AUTOSAVE, 'readonly');
    const req = tx.objectStore(STORE_AUTOSAVE).get('latest');
    return await new Promise((res, rej) => {
      req.onsuccess = () => res(req.result || null);
      req.onerror = () => rej(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveShaderPresetToDB(name: string, shader: PixelShaderSettings): Promise<void> {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_PRESETS, 'readwrite');
    tx.objectStore(STORE_PRESETS).put({ id: `shader_${Date.now()}`, kind: 'shader', name, shader });
  } catch {
    // ignore
  }
}

export async function saveCustomPaletteToDB(palette: PaletteData): Promise<void> {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_PRESETS, 'readwrite');
    tx.objectStore(STORE_PRESETS).put({ ...palette, kind: 'palette' });
  } catch {
    // ignore
  }
}
