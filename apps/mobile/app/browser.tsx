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
import { clearLinkedWorkstation, getLinkedWorkstation, saveLinkedWorkstation } from '../src/storage';

export default function BrowserScreen() {
  const navigation = useNavigation();
  const [status, setStatus] = useState<ConnStatus>(wsClient.getStatus());
  const [currentPath, setCurrentPath] = useState('');
  const [items, setItems] = useState<FileSystemItem[]>([]);
  const [navigating, setNavigating] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [pathStack, setPathStack] = useState<string[]>([]);
  const [reconnecting, setReconnecting] = useState(false);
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
        // Stamp lastConnectedAt once per session on first successful listing
        if (!stampedSession.current) {
          stampedSession.current = true;
          getLinkedWorkstation().then((linked) => {
            if (linked) saveLinkedWorkstation({ ...linked, lastConnectedAt: Date.now() });
          });
        }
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
    setNavigating(true);
    setPathStack((prev) => [...prev, currentPath]);
    navigate(item.absolutePath);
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
        // API unreachable — try reconnecting anyway
        reconnectWs(linked.api, linked.workstationId);
        return;
      }

      const { requiresPairing } = (await res.json()) as { requiresPairing: boolean };

      if (requiresPairing) {
        // Session expired — fresh pairing required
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
            disabled={navigating}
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
      {navigating && (
        <View style={styles.navOverlay}>
          <ActivityIndicator color="#6366f1" size="large" />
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
  itemFile: { color: '#64748b' },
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
  unlinkText: { color: '#94a3b8', fontSize: 13 },
  navOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
  },
});
