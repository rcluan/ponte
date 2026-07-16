import AsyncStorage from '@react-native-async-storage/async-storage';

export interface LinkedWorkstation {
  workstationId: string;
  api: string;               // HTTP base URL, e.g. http://192.168.1.27:3001
  homeDirectory: string;
  name: string;              // hostname — set at link time, kept current from WorkstationInfo
  customName?: string;       // user-set display name; shown instead of name when present
  lastConnectedAt?: number;
  identityPublicKey?: string; // base64 X25519 public key from QR code, used for E2E encryption
}

export type ViewMode = 'list' | 'grid';
export type SortField = 'name' | 'size' | 'createdAt' | 'modifiedAt';
export type SortDirection = 'asc' | 'desc';
export interface SortPref { field: SortField; direction: SortDirection; }
export type RemoveActivePreference = 'ask' | 'switch' | 'link-new';

const USER_TOKEN_KEY = '@ponte/user_token';
const WORKSTATIONS_KEY = '@ponte/linked_workstations';
const ACTIVE_ID_KEY = '@ponte/active_workstation_id';
const LEGACY_KEY = '@ponte/linked-workstation'; // pre-multi migration
const VIEW_MODE_KEY = '@ponte/view-mode';
const SORT_PREF_KEY = '@ponte/sort-pref';
const REMOVE_ACTIVE_PREF_KEY = '@ponte/remove_active_pref';
const SHOW_HIDDEN_KEY = '@ponte/show_hidden';

// User session token (set after login for multi-workstation access)
export async function getUserToken(): Promise<string | null> {
  return AsyncStorage.getItem(USER_TOKEN_KEY);
}

export async function saveUserToken(token: string): Promise<void> {
  await AsyncStorage.setItem(USER_TOKEN_KEY, token);
}

export async function clearUserToken(): Promise<void> {
  await AsyncStorage.removeItem(USER_TOKEN_KEY);
}

// One-time migration from single-workstation storage
async function migrate(): Promise<void> {
  const legacy = await AsyncStorage.getItem(LEGACY_KEY);
  if (!legacy) return;
  try {
    const old = JSON.parse(legacy) as Omit<LinkedWorkstation, 'name'>;
    const migrated: LinkedWorkstation = { ...old, name: 'Workstation' };
    await AsyncStorage.multiSet([
      [WORKSTATIONS_KEY, JSON.stringify([migrated])],
      [ACTIVE_ID_KEY, migrated.workstationId],
    ]);
  } catch {}
  await AsyncStorage.removeItem(LEGACY_KEY);
}

export async function getLinkedWorkstations(): Promise<LinkedWorkstation[]> {
  await migrate();
  const raw = await AsyncStorage.getItem(WORKSTATIONS_KEY);
  if (!raw) return [];
  try { return JSON.parse(raw) as LinkedWorkstation[]; } catch { return []; }
}

export async function getActiveWorkstationId(): Promise<string | null> {
  await migrate();
  return AsyncStorage.getItem(ACTIVE_ID_KEY);
}

export async function setActiveWorkstationId(id: string): Promise<void> {
  await AsyncStorage.setItem(ACTIVE_ID_KEY, id);
}

// Adds a workstation to the list (or updates it if same workstationId) and marks it active
export async function addLinkedWorkstation(ws: LinkedWorkstation): Promise<void> {
  const list = await getLinkedWorkstations();
  const idx = list.findIndex((w) => w.workstationId === ws.workstationId);
  if (idx >= 0) {
    list[idx] = ws;
  } else {
    list.push(ws);
  }
  await AsyncStorage.multiSet([
    [WORKSTATIONS_KEY, JSON.stringify(list)],
    [ACTIVE_ID_KEY, ws.workstationId],
  ]);
}

export async function updateLinkedWorkstation(
  workstationId: string,
  changes: Partial<LinkedWorkstation>,
): Promise<void> {
  const list = await getLinkedWorkstations();
  const idx = list.findIndex((w) => w.workstationId === workstationId);
  if (idx < 0) return;
  list[idx] = { ...list[idx], ...changes };
  await AsyncStorage.setItem(WORKSTATIONS_KEY, JSON.stringify(list));
}

export async function removeLinkedWorkstation(workstationId: string): Promise<void> {
  const list = await getLinkedWorkstations();
  const next = list.filter((w) => w.workstationId !== workstationId);
  await AsyncStorage.setItem(WORKSTATIONS_KEY, JSON.stringify(next));
}

// Returns the active workstation (falls back to first in list if no active id is set)
export async function getLinkedWorkstation(): Promise<LinkedWorkstation | null> {
  const [list, activeId] = await Promise.all([getLinkedWorkstations(), getActiveWorkstationId()]);
  if (activeId) {
    const found = list.find((w) => w.workstationId === activeId);
    if (found) return found;
  }
  return list[0] ?? null;
}

export async function getWorkstationIdentityKey(workstationId: string): Promise<string | null> {
  const list = await getLinkedWorkstations();
  return list.find((w) => w.workstationId === workstationId)?.identityPublicKey ?? null;
}

// Preferences
export async function getRemoveActivePreference(): Promise<RemoveActivePreference> {
  const raw = await AsyncStorage.getItem(REMOVE_ACTIVE_PREF_KEY);
  return (raw as RemoveActivePreference | null) ?? 'ask';
}

export async function setRemoveActivePreference(pref: RemoveActivePreference): Promise<void> {
  await AsyncStorage.setItem(REMOVE_ACTIVE_PREF_KEY, pref);
}

// View mode
export async function getViewMode(): Promise<ViewMode> {
  const raw = await AsyncStorage.getItem(VIEW_MODE_KEY);
  return raw === 'grid' ? 'grid' : 'list';
}

export async function saveViewMode(mode: ViewMode): Promise<void> {
  await AsyncStorage.setItem(VIEW_MODE_KEY, mode);
}

// Sort preference
const DEFAULT_SORT: SortPref = { field: 'name', direction: 'asc' };
const SORT_FIELDS: SortField[] = ['name', 'size', 'createdAt', 'modifiedAt'];

export async function getSortPref(): Promise<SortPref> {
  const raw = await AsyncStorage.getItem(SORT_PREF_KEY);
  if (!raw) return DEFAULT_SORT;
  try {
    const parsed = JSON.parse(raw) as SortPref;
    if (!SORT_FIELDS.includes(parsed.field)) return DEFAULT_SORT;
    if (parsed.direction !== 'asc' && parsed.direction !== 'desc') return DEFAULT_SORT;
    return parsed;
  } catch {
    return DEFAULT_SORT;
  }
}

export async function saveSortPref(pref: SortPref): Promise<void> {
  await AsyncStorage.setItem(SORT_PREF_KEY, JSON.stringify(pref));
}

// Hidden files visibility (files/folders whose name starts with a dot)
export async function getShowHidden(): Promise<boolean> {
  const raw = await AsyncStorage.getItem(SHOW_HIDDEN_KEY);
  return raw === 'true';
}

export async function saveShowHidden(show: boolean): Promise<void> {
  await AsyncStorage.setItem(SHOW_HIDDEN_KEY, String(show));
}
