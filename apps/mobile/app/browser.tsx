import { useEffect, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Pressable,
} from 'react-native';
import { router, useNavigation } from 'expo-router';
import type { FileSystemItem } from '@ponte/shared';
import type { DirectoryListingMessage } from '@ponte/shared';
import * as wsClient from '../src/ws-client';
import type { ConnStatus } from '../src/ws-client';
import { clearLinkedWorkstation, getLinkedWorkstation } from '../src/storage';

export default function BrowserScreen() {
  const navigation = useNavigation();
  const [status, setStatus] = useState<ConnStatus>(wsClient.getStatus());
  const [currentPath, setCurrentPath] = useState('');
  const [items, setItems] = useState<FileSystemItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [pathStack, setPathStack] = useState<string[]>([]);
  const requestedInitial = useRef(false);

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
    // If already connected on mount (e.g. coming from pairing flow), request immediately
    if (wsClient.getStatus() === 'connected') requestInitialListing();

    const unsubStatus = wsClient.onStatus((s) => {
      setStatus(s);
      if (s === 'connected') requestInitialListing();
    });
    const unsubMsg = wsClient.onMessage((msg) => {
      if (msg.type === 'DirectoryListing') {
        const { path, items: newItems } = msg as DirectoryListingMessage;
        setCurrentPath(path);
        setItems(newItems);
        setRefreshing(false);
      } else if (msg.type === 'WorkstationDisconnected') {
        setStatus('disconnected');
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
        <Pressable onPress={handleUnlink} style={styles.headerBtn}>
          <Text style={styles.unlinkText}>Unlink</Text>
        </Pressable>
      ),
    });
  }, [pathStack]);

  function navigate(path: string, forceRefresh = false) {
    wsClient.send({ type: 'NavigateRequest', path, forceRefresh });
  }

  function handleItemPress(item: FileSystemItem) {
    if (item.type !== 'dir') return;
    setPathStack((prev) => [...prev, currentPath]);
    navigate(item.absolutePath);
  }

  function goBack() {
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
        <TouchableOpacity style={styles.button} onPress={handleUnlink}>
          <Text style={styles.buttonText}>Unlink</Text>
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
            activeOpacity={item.type === 'dir' ? 0.6 : 1}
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
  itemFile: { color: '#64748b' },
  empty: { color: '#475569', textAlign: 'center', marginTop: 48, fontSize: 14 },
  subtitle: { color: '#64748b', marginTop: 12, fontSize: 14 },
  offlineTitle: { color: '#e2e8f0', fontSize: 18, fontWeight: '600' },
  button: {
    marginTop: 24,
    backgroundColor: '#6366f1',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
  },
  buttonText: { color: '#ffffff', fontSize: 16, fontWeight: '600' },
  headerBtn: { padding: 8 },
  headerBtnText: { color: '#6366f1', fontSize: 15 },
  unlinkText: { color: '#94a3b8', fontSize: 13 },
});
