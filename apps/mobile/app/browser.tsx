import { useEffect, useRef, useState } from 'react';
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { router, useNavigation } from 'expo-router';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { FileSystemItem } from '@ponte/shared';
import type { DirectoryListingMessage, DeleteResultMessage } from '@ponte/shared';
import * as wsClient from '../src/ws-client';
import type { ConnStatus } from '../src/ws-client';
import { clearLinkedWorkstation, getLinkedWorkstation, saveLinkedWorkstation } from '../src/storage';

// Extensions that can't be meaningfully edited as text — these keep the
// existing download-and-view (or share/delete) action sheet. Everything
// else, including extensionless files like Makefile/Dockerfile, opens in
// the terminal-based editor.
const BINARY_EXTENSIONS = new Set([
  '.pdf',
  '.png', '.jpg', '.jpeg', '.gif', '.bmp', '.ico', '.webp', '.svg',
  '.mp3', '.wav', '.flac', '.ogg', '.mp4', '.mov', '.avi', '.mkv', '.webm',
  '.zip', '.tar', '.gz', '.bz2', '.7z', '.rar',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.dat',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
]);

function isEditableFile(name: string): boolean {
  const dot = name.lastIndexOf('.');
  const ext = dot >= 0 ? name.slice(dot).toLowerCase() : '';
  return !BINARY_EXTENSIONS.has(ext);
}

export default function BrowserScreen() {
  const navigation = useNavigation();
  const [status, setStatus] = useState<ConnStatus>(wsClient.getStatus());
  const [currentPath, setCurrentPath] = useState('');
  const [items, setItems] = useState<FileSystemItem[]>([]);
  const [navigating, setNavigating] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [pathStack, setPathStack] = useState<string[]>([]);
  const [reconnecting, setReconnecting] = useState(false);
  const [downloadingFile, setDownloadingFile] = useState<string | null>(null);
  const requestedInitial = useRef(false);
  const stampedSession = useRef(false);

  function requestInitialListing() {
    if (requestedInitial.current) return;
    requestedInitial.current = true;
    getLinkedWorkstation().then((linked) => {
      if (linked?.homeDirectory) {
        wsClient.send({ type: 'NavigateRequest', path: linked.homeDirectory });
      }
    });
  }

  useEffect(() => {
    if (wsClient.getStatus() === 'connected') requestInitialListing();

    const unsubStatus = wsClient.onStatus((s) => {
      setStatus(s);
      if (s === 'connected') requestInitialListing();
      if (s === 'disconnected') setNavigating(false);
    });

    const unsubMsg = wsClient.onMessage((msg) => {
      if (msg.type === 'DirectoryListing') {
        const { path, items: newItems } = msg as DirectoryListingMessage;
        setCurrentPath(path);
        setItems(newItems);
        setNavigating(false);
        setRefreshing(false);
        if (!stampedSession.current) {
          stampedSession.current = true;
          getLinkedWorkstation().then((linked) => {
            if (linked) saveLinkedWorkstation({ ...linked, lastConnectedAt: Date.now() });
          });
        }
      } else if (msg.type === 'WorkstationDisconnected') {
        setStatus('disconnected');
      } else if (msg.type === 'DeleteResult') {
        const { path: deletedPath, success, error } = msg as DeleteResultMessage;
        if (success) {
          setItems((prev) => prev.filter((i) => i.absolutePath !== deletedPath));
        } else {
          Alert.alert('Delete failed', error ?? 'Unknown error');
        }
      }
    });

    return () => {
      unsubStatus();
      unsubMsg();
    };
  }, []);

  useEffect(() => {
    navigation.setOptions({
      headerLeft:
        pathStack.length > 0
          ? () => (
              <Pressable onPress={goBack} style={styles.headerBtn}>
                <Text style={styles.headerBtnText}>←  Back</Text>
              </Pressable>
            )
          : undefined,
      headerRight: () => (
        <View style={styles.headerRight}>
          <Pressable onPress={openTerminal} style={styles.headerBtn}>
            <Text style={styles.terminalIcon}>&gt;_</Text>
          </Pressable>
          <Pressable onPress={handleUnlink} style={styles.headerBtn}>
            <Text style={styles.unlinkText}>Unlink</Text>
          </Pressable>
        </View>
      ),
    });
  }, [pathStack, currentPath]);

  function navigate(path: string, forceRefresh = false) {
    wsClient.send({ type: 'NavigateRequest', path, forceRefresh });
  }

  function openTerminal() {
    router.push({ pathname: '/terminal', params: { cwd: currentPath } });
  }

  function handleItemPress(item: FileSystemItem) {
    if (item.type === 'dir') {
      setNavigating(true);
      setPathStack((prev) => [...prev, currentPath]);
      navigate(item.absolutePath);
    } else if (isEditableFile(item.name)) {
      router.push({ pathname: '/editor', params: { path: item.absolutePath, name: item.name } });
    } else {
      showFileActions(item);
    }
  }

  function showFileActions(item: FileSystemItem) {
    const options = ['Open', 'Share', 'Delete', 'Cancel'];
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { options, cancelButtonIndex: 3, destructiveButtonIndex: 2, title: item.name },
        (index) => {
          if (index === 0) handleOpen(item);
          else if (index === 1) handleShare(item);
          else if (index === 2) promptDelete(item);
        },
      );
    } else {
      Alert.alert(item.name, undefined, [
        { text: 'Open', onPress: () => handleOpen(item) },
        { text: 'Share', onPress: () => handleShare(item) },
        { text: 'Delete', style: 'destructive', onPress: () => promptDelete(item) },
        { text: 'Cancel', style: 'cancel' },
      ]);
    }
  }

  async function downloadToCache(item: FileSystemItem): Promise<string> {
    const linked = await getLinkedWorkstation();
    if (!linked) throw new Error('Not linked to a workstation');
    const url = `${linked.api}/workstations/${linked.workstationId}/files?path=${encodeURIComponent(item.absolutePath)}`;
    const destUri = `${FileSystem.cacheDirectory}${encodeURIComponent(item.name)}`;
    const result = await FileSystem.downloadAsync(url, destUri);
    if (result.status !== 200) throw new Error(`Server returned ${result.status}`);
    return result.uri;
  }

  async function handleOpen(item: FileSystemItem) {
    setDownloadingFile(item.id);
    try {
      const uri = await downloadToCache(item);
      router.push({ pathname: '/viewer', params: { uri, name: item.name } });
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : String(err));
    } finally {
      setDownloadingFile(null);
    }
  }

  async function handleShare(item: FileSystemItem) {
    setDownloadingFile(item.id);
    try {
      const uri = await downloadToCache(item);
      await Sharing.shareAsync(uri);
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : String(err));
    } finally {
      setDownloadingFile(null);
    }
  }

  function promptDelete(item: FileSystemItem) {
    Alert.alert(
      'Delete',
      `Are you sure you want to delete "${item.name}"? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => wsClient.send({ type: 'DeleteRequest', path: item.absolutePath }),
        },
      ],
    );
  }

  function goBack() {
    setNavigating(true);
    setPathStack((prev) => {
      const next = prev.slice(0, -1);
      const target = prev[prev.length - 1];
      if (target) navigate(target);
      return next;
    });
  }

  function handleRefresh() {
    setRefreshing(true);
    navigate(currentPath, true);
  }

  async function handleUnlink() {
    wsClient.disconnect();
    await clearLinkedWorkstation();
    router.replace('/link');
  }

  async function handleReconnect() {
    setReconnecting(true);
    try {
      const linked = await getLinkedWorkstation();
      if (!linked) {
        router.replace('/link');
        return;
      }

      const res = await fetch(`${linked.api}/workstations/reconnect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workstationId: linked.workstationId,
          lastConnectedAt: linked.lastConnectedAt ?? 0,
        }),
      });

      if (!res.ok) {
        reconnectWs(linked.api, linked.workstationId);
        return;
      }

      const { requiresPairing } = (await res.json()) as { requiresPairing: boolean };
      if (requiresPairing) {
        router.replace('/link');
      } else {
        reconnectWs(linked.api, linked.workstationId);
      }
    } finally {
      setReconnecting(false);
    }
  }

  function reconnectWs(api: string, workstationId: string) {
    requestedInitial.current = false;
    stampedSession.current = false;
    wsClient.connect(api, workstationId);
  }

  const busy = navigating || downloadingFile !== null;

  // ── Render ───────────────────────────────────────────────────────────────

  if (status === 'connecting' || (status === 'connected' && !currentPath)) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color="#6366f1" size="large" />
        <Text style={styles.subtitle}>
          {status === 'connecting' ? 'Connecting…' : 'Loading files…'}
        </Text>
      </View>
    );
  }

  if (status === 'disconnected') {
    return (
      <View style={styles.center}>
        <Text style={styles.offlineTitle}>Workstation offline</Text>
        <Text style={styles.subtitle}>Make sure the desktop app is running</Text>
        <TouchableOpacity
          style={[styles.button, reconnecting && styles.buttonDisabled]}
          onPress={handleReconnect}
          disabled={reconnecting}
        >
          {reconnecting ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : (
            <Text style={styles.buttonText}>Reconnect</Text>
          )}
        </TouchableOpacity>
        <TouchableOpacity onPress={handleUnlink} style={styles.unlinkBtn}>
          <Text style={styles.unlinkBtnText}>Unlink workstation</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.pathBar} numberOfLines={1}>
        {currentPath}
      </Text>
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.item}
            onPress={() => handleItemPress(item)}
            onLongPress={() => item.type === 'file' && showFileActions(item)}
            disabled={busy}
            activeOpacity={0.6}
          >
            <Text style={styles.itemIcon}>{item.type === 'dir' ? '📁' : '📄'}</Text>
            <Text style={[styles.itemName, item.type === 'file' && styles.itemFile]}>
              {item.name}
            </Text>
          </TouchableOpacity>
        )}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor="#6366f1"
          />
        }
        ListEmptyComponent={<Text style={styles.empty}>Empty directory</Text>}
      />
      {busy && (
        <View style={styles.navOverlay}>
          <ActivityIndicator color="#6366f1" size="large" />
          {downloadingFile !== null && (
            <Text style={styles.overlayText}>Downloading…</Text>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0f172a' },
  center: {
    flex: 1,
    backgroundColor: '#0f172a',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    gap: 16,
  },
  pathBar: {
    backgroundColor: '#1e293b',
    color: '#64748b',
    fontSize: 11,
    paddingHorizontal: 16,
    paddingVertical: 8,
    fontFamily: 'monospace',
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#1e293b',
  },
  itemIcon: { fontSize: 18, marginRight: 12 },
  itemName: { color: '#e2e8f0', fontSize: 15 },
  itemFile: { color: '#94a3b8' },
  empty: { color: '#475569', textAlign: 'center', marginTop: 48, fontSize: 14 },
  subtitle: { color: '#64748b', fontSize: 14, textAlign: 'center' },
  offlineTitle: { color: '#e2e8f0', fontSize: 18, fontWeight: '600' },
  button: {
    backgroundColor: '#6366f1',
    paddingHorizontal: 32,
    paddingVertical: 13,
    borderRadius: 8,
    minWidth: 160,
    alignItems: 'center',
  },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: '#ffffff', fontSize: 15, fontWeight: '600' },
  unlinkBtn: { padding: 8 },
  unlinkBtnText: { color: '#475569', fontSize: 13 },
  headerBtn: { padding: 8 },
  headerBtnText: { color: '#6366f1', fontSize: 15 },
  headerRight: { flexDirection: 'row', alignItems: 'center' },
  terminalIcon: { color: '#6366f1', fontSize: 16, fontFamily: 'monospace', fontWeight: '700' },
  unlinkText: { color: '#94a3b8', fontSize: 13 },
  navOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
  },
  overlayText: { color: '#94a3b8', fontSize: 14 },
});
