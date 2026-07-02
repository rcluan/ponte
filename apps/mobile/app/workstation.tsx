import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import type { WorkstationInfoMessage } from '@ponte/shared';
import * as wsClient from '../src/ws-client';
import type { ConnStatus } from '../src/ws-client';
import {
  getLinkedWorkstation,
  getLinkedWorkstations,
  updateLinkedWorkstation,
  removeLinkedWorkstation,
  setActiveWorkstationId,
  getRemoveActivePreference,
} from '../src/storage';
import type { LinkedWorkstation } from '../src/storage';

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex++;
  }
  return `${value.toFixed(1)} ${units[unitIndex]}`;
}

export default function WorkstationScreen() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<ConnStatus>(wsClient.getStatus());
  const [info, setInfo] = useState<WorkstationInfoMessage | null>(null);
  const [hibernating, setHibernating] = useState(wsClient.getHibernating());
  const [linked, setLinked] = useState<LinkedWorkstation | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [renameText, setRenameText] = useState('');

  useEffect(() => {
    getLinkedWorkstation().then(setLinked);

    if (wsClient.getStatus() === 'connected') {
      wsClient.send({ type: 'WorkstationInfoRequest' });
    }

    const unsubStatus = wsClient.onStatus((s) => {
      setStatus(s);
      if (s === 'connected') wsClient.send({ type: 'WorkstationInfoRequest' });
    });

    const unsubMsg = wsClient.onMessage((msg) => {
      if (msg.type === 'WorkstationInfo') {
        const received = msg as WorkstationInfoMessage;
        setInfo(received);
        // Keep stored hostname current (important for migrated workstations)
        getLinkedWorkstation().then((ws) => {
          if (ws) {
            updateLinkedWorkstation(ws.workstationId, { name: received.hostname });
            setLinked((prev) => prev ? { ...prev, name: received.hostname } : prev);
          }
        });
      } else if (msg.type === 'WorkstationDisconnected') {
        setStatus('disconnected');
      }
    });

    const unsubHibernating = wsClient.onHibernating((h) => {
      setHibernating(h);
      if (!h && wsClient.getStatus() === 'connected') {
        wsClient.send({ type: 'WorkstationInfoRequest' });
      }
    });

    return () => {
      unsubStatus();
      unsubMsg();
      unsubHibernating();
    };
  }, []);

  function displayName(): string {
    return linked?.customName ?? info?.hostname ?? linked?.name ?? '';
  }

  function startRename() {
    setRenameText(linked?.customName ?? info?.hostname ?? linked?.name ?? '');
    setRenaming(true);
  }

  async function commitRename() {
    if (!linked) { setRenaming(false); return; }
    const trimmed = renameText.trim();
    const defaultName = info?.hostname ?? linked.name;
    // Clear customName if blank or identical to the hostname (restoring the default)
    const newCustomName = (!trimmed || trimmed === defaultName) ? undefined : trimmed;
    await updateLinkedWorkstation(linked.workstationId, { customName: newCustomName });
    setLinked((prev) => prev ? { ...prev, customName: newCustomName } : prev);
    setRenaming(false);
  }

  function handleUnlink() {
    Alert.alert(t('workstationInfo.unlinkTitle'), t('workstationInfo.unlinkMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.remove'),
        style: 'destructive',
        onPress: async () => {
          wsClient.disconnect();
          const ws = await getLinkedWorkstation();
          if (ws) await removeLinkedWorkstation(ws.workstationId);

          const remaining = await getLinkedWorkstations();
          if (remaining.length === 0) {
            wsClient.bumpVersion();
            router.back();
            return;
          }

          const pref = await getRemoveActivePreference();

          if (pref === 'switch') {
            const next = [...remaining].sort(
              (a, b) => (b.lastConnectedAt ?? 0) - (a.lastConnectedAt ?? 0),
            )[0];
            wsClient.bumpVersion();
            await setActiveWorkstationId(next.workstationId);
            wsClient.connect(next.api, next.workstationId);
            router.navigate('/home');
          } else if (pref === 'link-new') {
            wsClient.bumpVersion();
            router.back();
          } else {
            Alert.alert(t('workstationInfo.whatToDo'), undefined, [
              {
                text: t('workstationInfo.switchToAvailable'),
                onPress: async () => {
                  const next = [...remaining].sort(
                    (a, b) => (b.lastConnectedAt ?? 0) - (a.lastConnectedAt ?? 0),
                  )[0];
                  wsClient.bumpVersion();
                  await setActiveWorkstationId(next.workstationId);
                  wsClient.connect(next.api, next.workstationId);
                  router.navigate('/home');
                },
              },
              {
                text: t('workstationInfo.linkNew'),
                onPress: () => {
                  wsClient.bumpVersion();
                  router.back();
                },
              },
              { text: t('common.cancel'), style: 'cancel' },
            ]);
          }
        },
      },
    ]);
  }

  const usedStorage = info ? info.totalStorage - info.freeStorage : 0;
  const usedFraction = info && info.totalStorage > 0 ? usedStorage / info.totalStorage : 0;
  const name = displayName();
  const hostnameChanged = linked?.customName && info?.hostname && linked.customName !== info.hostname;

  return (
    <View style={styles.container}>
      {hibernating ? (
        <View style={styles.center}>
          <Text style={styles.sleepIcon}>🌙</Text>
          <Text style={styles.offline}>{t('workstationInfo.sleeping')}</Text>
        </View>
      ) : status === 'disconnected' ? (
        <Text style={styles.offline}>{t('workstationInfo.offline')}</Text>
      ) : !info ? (
        <View style={styles.center}>
          <ActivityIndicator color="#6366f1" size="large" />
        </View>
      ) : (
        <View style={styles.section}>
          {/* Editable display name */}
          <TouchableOpacity style={styles.nameRow} onPress={startRename} activeOpacity={0.7}>
            <Text style={styles.hostname} numberOfLines={1}>{name}</Text>
            <Text style={styles.pencil}>✏</Text>
          </TouchableOpacity>

          {/* Only show hostname row when user has set a custom name */}
          {hostnameChanged && (
            <View style={styles.row}>
              <Text style={styles.label}>Hostname</Text>
              <Text style={styles.value}>{info.hostname}</Text>
            </View>
          )}

          <View style={styles.row}>
            <Text style={styles.label}>{t('workstationInfo.operatingSystem')}</Text>
            <Text style={styles.value}>{info.osName} {info.osVersion}</Text>
          </View>

          <View style={styles.row}>
            <Text style={styles.label}>{t('workstationInfo.storage')}</Text>
            <Text style={styles.value}>
              {formatBytes(usedStorage)} {t('workstationInfo.usedOf')} {formatBytes(info.totalStorage)}
            </Text>
            {info.totalStorage > 0 && (
              <View style={styles.barTrack}>
                <View style={[styles.barFill, { width: `${Math.min(usedFraction * 100, 100)}%` }]} />
              </View>
            )}
            <Text style={styles.available}>{formatBytes(info.freeStorage)} {t('workstationInfo.available')}</Text>
          </View>
        </View>
      )}

      <TouchableOpacity onPress={handleUnlink} style={styles.unlinkBtn}>
        <Text style={styles.unlinkBtnText}>{t('workstationInfo.unlink')}</Text>
      </TouchableOpacity>

      {/* Rename modal */}
      <Modal visible={renaming} transparent animationType="fade">
        <View style={styles.overlay}>
          <View style={styles.modal}>
            <Text style={styles.modalTitle}>{t('workstationInfo.renameTitle')}</Text>
            <TextInput
              style={styles.input}
              value={renameText}
              onChangeText={setRenameText}
              autoFocus
              selectTextOnFocus
              placeholder={info?.hostname ?? linked?.name ?? ''}
              placeholderTextColor="#475569"
              returnKeyType="done"
              onSubmitEditing={commitRename}
            />
            <Text style={styles.modalHint}>{t('workstationInfo.renameHint')}</Text>
            <View style={styles.modalButtons}>
              <TouchableOpacity onPress={() => setRenaming(false)} style={styles.modalBtn}>
                <Text style={styles.modalBtnText}>{t('common.cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={commitRename} style={[styles.modalBtn, styles.modalBtnPrimary]}>
                <Text style={[styles.modalBtnText, styles.modalBtnPrimaryText]}>{t('common.save')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0f172a', padding: 24, justifyContent: 'space-between' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  section: { gap: 20 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  hostname: { color: '#e2e8f0', fontSize: 22, fontWeight: '700', flex: 1 },
  pencil: { color: '#475569', fontSize: 16 },
  row: { gap: 6 },
  label: { color: '#64748b', fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5 },
  value: { color: '#e2e8f0', fontSize: 16 },
  barTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: '#1e293b',
    overflow: 'hidden',
    marginTop: 4,
  },
  barFill: { height: '100%', backgroundColor: '#6366f1', borderRadius: 4 },
  available: { color: '#475569', fontSize: 13, marginTop: 2 },
  sleepIcon: { fontSize: 48, marginBottom: 8 },
  offline: { color: '#64748b', fontSize: 14, textAlign: 'center', marginTop: 48 },
  unlinkBtn: { padding: 12, alignItems: 'center' },
  unlinkBtnText: { color: '#ef4444', fontSize: 14, fontWeight: '600' },

  // Modal
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modal: { backgroundColor: '#1e293b', borderRadius: 16, padding: 24, width: '100%', gap: 12 },
  modalTitle: { color: '#e2e8f0', fontSize: 17, fontWeight: '700' },
  modalHint: { color: '#475569', fontSize: 12 },
  input: {
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 8,
    color: '#e2e8f0',
    fontSize: 15,
    padding: 12,
  },
  modalButtons: { flexDirection: 'row', gap: 10, marginTop: 4 },
  modalBtn: {
    flex: 1,
    padding: 12,
    borderRadius: 8,
    backgroundColor: '#0f172a',
    alignItems: 'center',
  },
  modalBtnPrimary: { backgroundColor: '#6366f1' },
  modalBtnText: { color: '#94a3b8', fontSize: 15, fontWeight: '600' },
  modalBtnPrimaryText: { color: '#fff' },
});
