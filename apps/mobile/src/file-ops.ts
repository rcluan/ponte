import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';

export async function openFileUrl(url: string, name: string): Promise<string | null> {
  const dest = `${FileSystem.cacheDirectory}${encodeURIComponent(name)}`;
  const result = await FileSystem.downloadAsync(url, dest);
  if (result.status !== 200) throw new Error(`Server returned ${result.status}`);
  return result.uri;
}

export async function shareFileUrl(url: string, name: string): Promise<void> {
  const uri = await openFileUrl(url, name);
  if (uri) await Sharing.shareAsync(uri);
}
