import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = '@ponte/linked-workstation';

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
