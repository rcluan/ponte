import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { router, useFocusEffect, useNavigation } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { LinkView } from '../../src/LinkView';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { FileSystemItem } from '@ponte/shared';
import type { DirectoryListingMessage, DeleteResultMessage } from '@ponte/shared';
import * as wsClient from '../../src/ws-client';
import type { ConnStatus } from '../../src/ws-client';
import {
  getLinkedWorkstation,
  getLinkedWorkstations,
  updateLinkedWorkstation,
  removeLinkedWorkstation,
  getViewMode,
  saveViewMode,
  getSortPref,
  saveSortPref,
  getShowHidden,
  saveShowHidden,
} from '../../src/storage';
import type { ViewMode, SortField, SortDirection, SortPref } from '../../src/storage';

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

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex++;
  }
  return `${value.toFixed(1)} ${units[unitIndex]}`;
}

function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function sortItems(items: FileSystemItem[], sort: SortPref): FileSystemItem[] {
  return [...items].sort((a, b) => {
    let cmp: number;
    switch (sort.field) {
      case 'size': cmp = a.size - b.size; break;
      case 'createdAt': cmp = a.createdAt - b.createdAt; break;
      case 'modifiedAt': cmp = a.modifiedAt - b.modifiedAt; break;
      default: cmp = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }); break;
    }
    return sort.direction === 'asc' ? cmp : -cmp;
  });
}

const SORT_FIELDS: SortField[] = ['name', 'size', 'modifiedAt', 'createdAt'];
const SORT_DEFAULT_DIRECTION: Record<SortField, SortDirection> = {
  name: 'asc', size: 'desc', createdAt: 'desc', modifiedAt: 'desc',
};

const GRID_GAP = 10;

export default function WorkstationTab() {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const { width } = useWindowDimensions();
  const [status, setStatus] = useState<ConnStatus>(wsClient.getStatus());
  const [currentPath, setCurrentPath] = useState('');
  const [items, setItems] = useState<FileSystemItem[]>([]);
  const [navigating, setNavigating] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [pathStack, setPathStack] = useState<string[]>([]);
  const [reconnecting, setReconnecting] = useState(false);
  const [downloadingFile, setDownloadingFile] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [sortPref, setSortPref] = useState<SortPref>({ field: 'name', direction: 'asc' });
  const [showHidden, setShowHidden] = useState(false);
  const [hibernating, setHibernating] = useState(wsClient.getHibernating());
  const [searchQuery, setSearchQuery] = useState('');
  const [hasLinked, setHasLinked] = useState<boolean | null>(null); // null = checking
  const requestedInitial = useRef(false);
  const stampedSession = useRef(false);
  const connectionVersion = useRef(wsClient.getVersion());

  useEffect(() => {
    getViewMode().then(setViewMode);
    getSortPref().then(setSortPref);
    getShowHidden().then(setShowHidden);
  }, []);

  useFocusEffect(useCallback(() => {
    const v = wsClient.getVersion();
    if (v !== connectionVersion.current) {
      connectionVersion.current = v;
      requestedInitial.current = false;
      stampedSession.current = false;
      setCurrentPath('');
      setItems([]);
      setPathStack([]);
      setNavigating(false);
      setDownloadingFile(null);
      setSearchQuery('');
    }
    getLinkedWorkstation().then((linked) => {
      if (!linked) {
        setHasLinked(false);
        navigation.setOptions({ tabBarLabel: t('tabs.workstation'), title: t('tabs.workstation') });
        return;
      }
      setHasLinked(true);
      const name = linked.customName ?? linked.name;
      navigation.setOptions({ tabBarLabel: name, title: name });
      if (wsClient.getStatus() === 'connected' && !requestedInitial.current) {
        requestInitialListing();
      }
    });
  }, []));

  function requestInitialListing() {
    if (requestedInitial.current) return;
    requestedInitial.current = true;
    getLinkedWorkstation().then((linked) => {
      if (linked?.homeDirectory) {
        wsClient.send({ type: 'NavigateRequest', path: linked.homeDirectory });
      }
    });
  }

  async function handleLinked() {
    requestedInitial.current = false;
    stampedSession.current = false;
    const linked = await getLinkedWorkstation();
    if (!linked) return;
    setHasLinked(true);
    const name = linked.customName ?? linked.name;
    navigation.setOptions({ tabBarLabel: name, title: name });
    requestInitialListing();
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
        setSearchQuery('');
        setNavigating(false);
        setRefreshing(false);
        if (!stampedSession.current) {
          stampedSession.current = true;
          getLinkedWorkstation().then((linked) => {
            if (linked) updateLinkedWorkstation(linked.workstationId, { lastConnectedAt: Date.now() });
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

    const unsubHibernating = wsClient.onHibernating(setHibernating);

    return () => {
      unsubStatus();
      unsubMsg();
      unsubHibernating();
    };
  }, []);

  // Update header whenever path stack, current path, or link state changes
  useEffect(() => {
    navigation.setOptions({
      headerLeft:
        hasLinked && pathStack.length > 0
          ? () => (
              <Pressable onPress={goBack} style={styles.headerBtn}>
                <Text style={styles.headerBtnText}>{t('common.back')}</Text>
              </Pressable>
            )
          : undefined,
      headerRight: () => (
        <View style={styles.headerRight}>
          {hasLinked && (
            <Pressable
              onPress={() => router.push({ pathname: '/terminal', params: { cwd: currentPath } })}
              style={styles.headerBtn}
            >
              <Text style={styles.terminalIcon}>&gt;_</Text>
            </Pressable>
          )}
          <Pressable onPress={() => router.push('/settings')} style={styles.headerBtn}>
            <Text style={styles.headerIcon}>⚙</Text>
          </Pressable>
        </View>
      ),
    });
  }, [pathStack, currentPath, hasLinked]);

  function navigate(path: string, forceRefresh = false) {
    wsClient.send({ type: 'NavigateRequest', path, forceRefresh });
  }

  function selectSortField(field: SortField) {
    setSortPref((prev) => {
      const next: SortPref =
        prev.field === field
          ? { field, direction: prev.direction === 'asc' ? 'desc' : 'asc' }
          : { field, direction: SORT_DEFAULT_DIRECTION[field] };
      saveSortPref(next);
      return next;
    });
  }

  function toggleShowHidden() {
    setShowHidden((prev) => {
      const next = !prev;
      saveShowHidden(next);
      return next;
    });
  }

  function openSortMenu() {
    const SORT_LABELS: Record<SortField, string> = {
      name: t('browser.sortName'),
      size: t('browser.sortSize'),
      createdAt: t('browser.sortCreatedAt'),
      modifiedAt: t('browser.sortModifiedAt'),
    };
    const labelFor = (f: SortField) =>
      SORT_LABELS[f] + (sortPref.field === f ? (sortPref.direction === 'asc' ? '  ↑' : '  ↓') : '');
    const hiddenLabel = (showHidden ? '✓ ' : '') + t('browser.showHiddenFiles');

    if (Platform.OS === 'ios') {
      const options = [...SORT_FIELDS.map(labelFor), hiddenLabel, t('common.cancel')];
      ActionSheetIOS.showActionSheetWithOptions(
        { options, cancelButtonIndex: options.length - 1, title: t('browser.sortTitle') },
        (index) => {
          if (index < SORT_FIELDS.length) selectSortField(SORT_FIELDS[index]);
          else if (index === SORT_FIELDS.length) toggleShowHidden();
        },
      );
    } else {
      Alert.alert(t('browser.sortTitle'), undefined, [
        ...SORT_FIELDS.map((f) => ({ text: labelFor(f), onPress: () => selectSortField(f) })),
        { text: hiddenLabel, onPress: toggleShowHidden },
        { text: t('common.cancel'), style: 'cancel' as const },
      ]);
    }
  }

  function openDisplayMenu() {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { options: [t('browser.displayGrid'), t('browser.displayList'), t('common.cancel')], cancelButtonIndex: 2, title: t('browser.displayTitle') },
        (index) => {
          if (index === 0) { setViewMode('grid'); saveViewMode('grid'); }
          else if (index === 1) { setViewMode('list'); saveViewMode('list'); }
        },
      );
    } else {
      Alert.alert(t('browser.displayTitle'), undefined, [
        { text: t('browser.displayGrid'), onPress: () => { setViewMode('grid'); saveViewMode('grid'); } },
        { text: t('browser.displayList'), onPress: () => { setViewMode('list'); saveViewMode('list'); } },
        { text: t('common.cancel'), style: 'cancel' as const },
      ]);
    }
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
    const linked = await getLinkedWorkstation();
    if (linked) await removeLinkedWorkstation(linked.workstationId);
    const remaining = await getLinkedWorkstations();
    if (remaining.length === 0) {
      setHasLinked(false);
      setCurrentPath('');
      setItems([]);
      setPathStack([]);
      requestedInitial.current = false;
      stampedSession.current = false;
      navigation.setOptions({ tabBarLabel: t('tabs.workstation'), title: t('tabs.workstation') });
    } else {
      router.navigate('/home/workstations');
    }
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
  const filteredItems = useMemo(() => {
    const visible = showHidden ? items : items.filter((i) => !i.name.startsWith('.'));
    const sorted = sortItems(visible, sortPref);
    if (!searchQuery.trim()) return sorted;
    const q = searchQuery.toLowerCase();
    return sorted.filter((i) => i.name.toLowerCase().includes(q));
  }, [items, sortPref, showHidden, searchQuery]);

  const numColumns = viewMode === 'grid' ? (width >= 600 ? 3 : 2) : 1;
  const gridItemWidth = viewMode === 'grid' ? (width - (numColumns + 1) * GRID_GAP) / numColumns : 0;

  function renderItem(item: FileSystemItem) {
    if (viewMode === 'grid') {
      return (
        <TouchableOpacity
          style={[styles.gridItem, { width: gridItemWidth }]}
          onPress={() => handleItemPress(item)}
          onLongPress={() => item.type === 'file' && showFileActions(item)}
          disabled={busy}
          activeOpacity={0.6}
        >
          <Text style={styles.gridIcon}>{item.type === 'dir' ? '📁' : '📄'}</Text>
          <Text style={[styles.gridName, item.type === 'file' && styles.itemFile]} numberOfLines={2}>
            {item.name}
          </Text>
          {item.type === 'file' && <Text style={styles.gridMeta}>{formatSize(item.size)}</Text>}
        </TouchableOpacity>
      );
    }

    return (
      <TouchableOpacity
        style={styles.item}
        onPress={() => handleItemPress(item)}
        onLongPress={() => item.type === 'file' && showFileActions(item)}
        disabled={busy}
        activeOpacity={0.6}
      >
        <Text style={styles.itemIcon}>{item.type === 'dir' ? '📁' : '📄'}</Text>
        <View style={styles.itemTextWrap}>
          <Text style={[styles.itemName, item.type === 'file' && styles.itemFile]} numberOfLines={1}>
            {item.name}
          </Text>
          <Text style={styles.itemMeta}>
            {item.type === 'file' ? `${formatSize(item.size)} · ` : ''}{formatDate(item.modifiedAt)}
          </Text>
        </View>
      </TouchableOpacity>
    );
  }

  // ── Render ────────────────────────────────────────────────────────────────

  if (hasLinked === null) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color="#6366f1" size="large" />
      </View>
    );
  }

  if (hasLinked === false) {
    return <LinkView onLinked={handleLinked} />;
  }

  if (status === 'connecting' || (status === 'connected' && !currentPath)) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color="#6366f1" size="large" />
        <Text style={styles.subtitle}>
          {status === 'connecting' ? t('browser.connecting') : t('browser.loadingFiles')}
        </Text>
      </View>
    );
  }

  if (hibernating) {
    return (
      <View style={styles.center}>
        <Text style={styles.sleepIcon}>🌙</Text>
        <Text style={styles.offlineTitle}>{t('browser.sleeping')}</Text>
        <Text style={styles.subtitle}>{t('browser.sleepingSubtitle')}</Text>
      </View>
    );
  }

  if (status === 'disconnected') {
    return (
      <View style={styles.center}>
        <Text style={styles.offlineTitle}>{t('browser.offline')}</Text>
        <Text style={styles.subtitle}>{t('browser.offlineSubtitle')}</Text>
        <TouchableOpacity
          style={[styles.button, reconnecting && styles.buttonDisabled]}
          onPress={handleReconnect}
          disabled={reconnecting}
        >
          {reconnecting ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : (
            <Text style={styles.buttonText}>{t('browser.reconnect')}</Text>
          )}
        </TouchableOpacity>
        <TouchableOpacity onPress={handleUnlink} style={styles.unlinkBtn}>
          <Text style={styles.unlinkBtnText}>{t('browser.unlinkWorkstation')}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Sub-header: search + sort + display */}
      <View style={styles.subHeader}>
        <View style={styles.searchContainer}>
          <TextInput
            style={styles.searchInput}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder={t('browser.search')}
            placeholderTextColor="#475569"
            clearButtonMode="while-editing"
            returnKeyType="search"
          />
        </View>
        <TouchableOpacity style={styles.subBtn} onPress={openSortMenu} activeOpacity={0.7}>
          <Text style={styles.subBtnText}>⇅</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.subBtn} onPress={openDisplayMenu} activeOpacity={0.7}>
          <Text style={styles.subBtnText}>{t('browser.display')}</Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.pathBar} numberOfLines={1}>{currentPath}</Text>

      <FlatList
        key={viewMode === 'grid' ? `grid-${numColumns}` : 'list'}
        data={filteredItems}
        keyExtractor={(item) => item.id}
        numColumns={numColumns}
        contentContainerStyle={viewMode === 'grid' ? styles.gridContent : undefined}
        columnWrapperStyle={viewMode === 'grid' ? styles.gridRow : undefined}
        renderItem={({ item }) => renderItem(item)}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor="#6366f1" />
        }
        ListEmptyComponent={
          <Text style={styles.empty}>
            {searchQuery.trim() ? t('browser.noMatches') : t('browser.emptyDirectory')}
          </Text>
        }
      />

      {busy && (
        <View style={styles.navOverlay}>
          <ActivityIndicator color="#6366f1" size="large" />
          {downloadingFile !== null && <Text style={styles.overlayText}>{t('browser.downloading')}</Text>}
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

  // Sub-header
  subHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1e293b',
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#334155',
  },
  searchContainer: {
    flex: 1,
    backgroundColor: '#0f172a',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  searchInput: {
    color: '#e2e8f0',
    fontSize: 14,
  },
  subBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#0f172a',
    borderRadius: 8,
  },
  subBtnText: { color: '#94a3b8', fontSize: 13, fontWeight: '500' },

  pathBar: {
    backgroundColor: '#0f172a',
    color: '#475569',
    fontSize: 11,
    paddingHorizontal: 16,
    paddingVertical: 6,
    fontFamily: 'monospace',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#1e293b',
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
  itemTextWrap: { flex: 1 },
  itemName: { color: '#e2e8f0', fontSize: 15 },
  itemFile: { color: '#94a3b8' },
  itemMeta: { color: '#475569', fontSize: 12, marginTop: 2 },
  empty: { color: '#475569', textAlign: 'center', marginTop: 48, fontSize: 14 },
  subtitle: { color: '#64748b', fontSize: 14, textAlign: 'center' },
  sleepIcon: { fontSize: 48, marginBottom: 8 },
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
  headerIcon: { color: '#6366f1', fontSize: 18 },
  terminalIcon: { color: '#6366f1', fontSize: 16, fontFamily: 'monospace', fontWeight: '700' },
  navOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
  },
  overlayText: { color: '#94a3b8', fontSize: 14 },
  gridContent: { padding: GRID_GAP, gap: GRID_GAP },
  gridRow: { gap: GRID_GAP },
  gridItem: {
    aspectRatio: 1,
    backgroundColor: '#1e293b',
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 8,
    gap: 4,
  },
  gridIcon: { fontSize: 32 },
  gridName: { color: '#e2e8f0', fontSize: 12, textAlign: 'center' },
  gridMeta: { color: '#475569', fontSize: 11 },
});
