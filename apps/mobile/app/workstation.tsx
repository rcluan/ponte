import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import type { WorkstationInfoMessage } from '@ponte/shared';
import * as wsClient from '../src/ws-client';
import type { ConnStatus } from '../src/ws-client';
import { getLinkedWorkstation, updateLinkedWorkstation, removeLinkedWorkstation } from '../src/storage';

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
  const [status, setStatus] = useState<ConnStatus>(wsClient.getStatus());
  const [info, setInfo] = useState<WorkstationInfoMessage | null>(null);
  const [hibernating, setHibernating] = useState(wsClient.getHibernating());

  useEffect(() => {
    if (wsClient.getStatus() === 'connected') {
      wsClient.send({ type: 'WorkstationInfoRequest' });
    }

    const unsubStatus = wsClient.onStatus((s) => {
      setStatus(s);
      if (s === 'connected') wsClient.send({ type: 'WorkstationInfoRequest' });
    });

    const unsubMsg = wsClient.onMessage((msg) => {
      if (msg.type === 'WorkstationInfo') {
        const info = msg as WorkstationInfoMessage;
        setInfo(info);
        // Keep stored hostname current (important for migrated workstations)
        getLinkedWorkstation().then((linked) => {
          if (linked) updateLinkedWorkstation(linked.workstationId, { name: info.hostname });
        });
      } else if (msg.type === 'WorkstationDisconnected') {
        setStatus('disconnected');
      }
    });

    const unsubHibernating = wsClient.onHibernating((h) => {
      setHibernating(h);
      // Machine just woke up — refresh info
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

  function handleUnlink() {
    Alert.alert('Unlink workstation', 'Remove this workstation from your list?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          wsClient.disconnect();
          const linked = await getLinkedWorkstation();
          if (linked) await removeLinkedWorkstation(linked.workstationId);
          router.replace('/workstations');
        },
      },
    ]);
  }

  const usedStorage = info ? info.totalStorage - info.freeStorage : 0;
  const usedFraction = info && info.totalStorage > 0 ? usedStorage / info.totalStorage : 0;

  return (
    <View style={styles.container}>
      {hibernating ? (
        <View style={styles.center}>
          <Text style={styles.sleepIcon}>🌙</Text>
          <Text style={styles.offline}>Workstation is sleeping</Text>
        </View>
      ) : status === 'disconnected' ? (
        <Text style={styles.offline}>Workstation offline — info unavailable</Text>
      ) : !info ? (
        <View style={styles.center}>
          <ActivityIndicator color="#6366f1" size="large" />
        </View>
      ) : (
        <View style={styles.section}>
          <Text style={styles.hostname}>{info.hostname}</Text>

          <View style={styles.row}>
            <Text style={styles.label}>Operating System</Text>
            <Text style={styles.value}>{info.osName} {info.osVersion}</Text>
          </View>

          <View style={styles.row}>
            <Text style={styles.label}>Storage</Text>
            <Text style={styles.value}>
              {formatBytes(usedStorage)} used of {formatBytes(info.totalStorage)}
            </Text>
            {info.totalStorage > 0 && (
              <View style={styles.barTrack}>
                <View style={[styles.barFill, { width: `${Math.min(usedFraction * 100, 100)}%` }]} />
              </View>
            )}
            <Text style={styles.available}>{formatBytes(info.freeStorage)} available</Text>
          </View>
        </View>
      )}

      <TouchableOpacity onPress={handleUnlink} style={styles.unlinkBtn}>
        <Text style={styles.unlinkBtnText}>Unlink workstation</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0f172a', padding: 24, justifyContent: 'space-between' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  section: { gap: 20 },
  hostname: { color: '#e2e8f0', fontSize: 22, fontWeight: '700' },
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
  barFill: {
    height: '100%',
    backgroundColor: '#6366f1',
    borderRadius: 4,
  },
  available: { color: '#475569', fontSize: 13, marginTop: 2 },
  sleepIcon: { fontSize: 48, marginBottom: 8 },
  offline: { color: '#64748b', fontSize: 14, textAlign: 'center', marginTop: 48 },
  unlinkBtn: { padding: 12, alignItems: 'center' },
  unlinkBtnText: { color: '#ef4444', fontSize: 14, fontWeight: '600' },
});
