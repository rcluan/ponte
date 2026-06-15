import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = '@ponte/linked-workstation';
const VIEW_MODE_KEY = '@ponte/view-mode';
const SORT_PREF_KEY = '@ponte/sort-pref';

export interface LinkedWorkstation {
  workstationId: string;
  api: string; // HTTP base URL, e.g. http://192.168.1.27:3001
  homeDirectory: string;
  lastConnectedAt?: number; // Unix ms — updated each session, used for reconnect gating
}

export async function getLinkedWorkstation(): Promise<LinkedWorkstation | null> {
  const raw = await AsyncStorage.getItem(KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as LinkedWorkstation;
  } catch {
    return null;
  }
}

export async function saveLinkedWorkstation(data: LinkedWorkstation): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(data));
}

export async function clearLinkedWorkstation(): Promise<void> {
  await AsyncStorage.removeItem(KEY);
}

export type ViewMode = 'list' | 'grid';

export async function getViewMode(): Promise<ViewMode> {
  const raw = await AsyncStorage.getItem(VIEW_MODE_KEY);
  return raw === 'grid' ? 'grid' : 'list';
}

export async function saveViewMode(mode: ViewMode): Promise<void> {
  await AsyncStorage.setItem(VIEW_MODE_KEY, mode);
}

export type SortField = 'name' | 'size' | 'createdAt' | 'modifiedAt';
export type SortDirection = 'asc' | 'desc';

export interface SortPref {
  field: SortField;
  direction: SortDirection;
}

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
