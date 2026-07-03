import { useCallback, useState } from 'react';
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import * as wsClient from '../../src/ws-client';
import {
  getLinkedWorkstations,
  getActiveWorkstationId,
  setActiveWorkstationId,
  updateLinkedWorkstation,
  removeLinkedWorkstation,
  getRemoveActivePreference,
  setRemoveActivePreference,
} from '../../src/storage';
import type { LinkedWorkstation, RemoveActivePreference } from '../../src/storage';

function displayName(ws: LinkedWorkstation): string {
  return ws.customName ?? ws.name;
}

function formatLastSeen(ts: number | undefined, t: TFunction): string {
  if (!ts) return t('time.neverConnected');
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return t('time.justNow');
  if (mins < 60) return t('time.minutesAgo', { count: mins });
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return t('time.hoursAgo', { count: hrs });
  return t('time.daysAgo', { count: Math.floor(hrs / 24) });
}

export default function WorkstationsTab() {
  const { t } = useTranslation();
  const [workstations, setWorkstations] = useState<LinkedWorkstation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [renameTarget, setRenameTarget] = useState<LinkedWorkstation | null>(null);
  const [renameText, setRenameText] = useState('');

  const [removeTarget, setRemoveTarget] = useState<LinkedWorkstation | null>(null);
  const [rememberChoice, setRememberChoice] = useState(false);

  useFocusEffect(useCallback(() => {
    load();
  }, []));

  async function load() {
    setLoading(true);
    const [list, id] = await Promise.all([getLinkedWorkstations(), getActiveWorkstationId()]);
    setWorkstations(list);
    setActiveId(id ?? list[0]?.workstationId ?? null);
    setLoading(false);
  }

  async function switchTo(ws: LinkedWorkstation) {
    wsClient.bumpVersion();
    await setActiveWorkstationId(ws.workstationId);
    wsClient.disconnect();
    wsClient.connect(ws.api, ws.workstationId);
    router.navigate('/home');
  }

  function handlePress(ws: LinkedWorkstation) {
    if (ws.workstationId === activeId) {
      router.push('/workstation');
    } else {
      switchTo(ws);
    }
  }

  function handleLongPress(ws: LinkedWorkstation) {
    const options = [t('common.rename'), t('common.delete'), t('common.cancel')];
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { options, cancelButtonIndex: 2, destructiveButtonIndex: 1, title: displayName(ws) },
        (i) => { if (i === 0) startRename(ws); else if (i === 1) handleDelete(ws); },
      );
    } else {
      Alert.alert(displayName(ws), undefined, [
        { text: t('common.rename'), onPress: () => startRename(ws) },
        { text: t('common.delete'), style: 'destructive', onPress: () => handleDelete(ws) },
        { text: t('common.cancel'), style: 'cancel' },
      ]);
    }
  }

  function startRename(ws: LinkedWorkstation) {
    setRenameTarget(ws);
    setRenameText(ws.customName ?? ws.name);
  }

  async function commitRename() {
    if (!renameTarget) return;
    const trimmed = renameText.trim();
    if (trimmed) {
      await updateLinkedWorkstation(renameTarget.workstationId, { customName: trimmed });
      await load();
    }
    setRenameTarget(null);
  }

  async function handleDelete(ws: LinkedWorkstation) {
    if (ws.workstationId !== activeId) {
      Alert.alert(
        t('workstations.removeTitle', { name: displayName(ws) }),
        t('workstations.removeMessage'),
        [
          { text: t('common.cancel'), style: 'cancel' },
          {
            text: t('common.remove'),
            style: 'destructive',
            onPress: async () => { await removeLinkedWorkstation(ws.workstationId); await load(); },
          },
        ],
      );
      return;
    }

    const pref = await getRemoveActivePreference();
    const others = workstations.filter((w) => w.workstationId !== ws.workstationId);

    if (pref === 'switch' && others.length > 0) {
      await doSwitch(ws, others);
    } else if (pref === 'link-new') {
      await doLinkNew(ws);
    } else {
      setRemoveTarget(ws);
      setRememberChoice(false);
    }
  }

  async function doSwitch(removing: LinkedWorkstation, others: LinkedWorkstation[]) {
    const next = [...others].sort((a, b) => (b.lastConnectedAt ?? 0) - (a.lastConnectedAt ?? 0))[0];
    await removeLinkedWorkstation(removing.workstationId);
    await switchTo(next);
  }

  async function doLinkNew(removing: LinkedWorkstation) {
    wsClient.disconnect();
    await removeLinkedWorkstation(removing.workstationId);
    router.replace('/link');
  }

  async function handleRemoveActiveChoice(choice: 'switch' | 'link-new') {
    if (!removeTarget) return;
    const others = workstations.filter((w) => w.workstationId !== removeTarget.workstationId);
    const target = removeTarget;
    setRemoveTarget(null);

    if (rememberChoice) {
      const canSwitch = choice === 'switch' && others.length > 0;
      await setRemoveActivePreference(canSwitch ? 'switch' : 'link-new');
    }

    if (choice === 'switch' && others.length > 0) {
      await doSwitch(target, others);
    } else {
      await doLinkNew(target);
    }
  }

  const others = removeTarget
    ? workstations.filter((w) => w.workstationId !== removeTarget.workstationId)
    : [];

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color="#6366f1" size="large" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <FlatList
        data={workstations}
        keyExtractor={(w) => w.workstationId}
        renderItem={({ item }) => {
          const isActive = item.workstationId === activeId;
          return (
            <TouchableOpacity
              style={styles.row}
              onPress={() => handlePress(item)}
              onLongPress={() => handleLongPress(item)}
              activeOpacity={0.7}
            >
              <View style={styles.rowLeft}>
                <View style={[styles.dot, isActive && styles.dotActive]} />
                <View>
                  <Text style={styles.name}>{displayName(item)}</Text>
                  <Text style={styles.meta}>
                    {isActive ? t('workstations.active') : ''}{formatLastSeen(item.lastConnectedAt, t)}
                  </Text>
                </View>
              </View>
              <Text style={styles.chevron}>{isActive ? 'ℹ' : '›'}</Text>
            </TouchableOpacity>
          );
        }}
        ListEmptyComponent={
          <Text style={styles.empty}>{t('workstations.noWorkstations')}</Text>
        }
        ItemSeparatorComponent={() => <View style={styles.separator} />}
      />

      <TouchableOpacity
        style={styles.addBtn}
        onPress={async () => {
          const list = await getLinkedWorkstations();
          if (list.length > 0) {
            router.push('/auth');
          } else {
            router.push('/link');
          }
        }}
      >
        <Text style={styles.addBtnText}>{t('workstations.linkNew')}</Text>
      </TouchableOpacity>

      {/* Rename modal */}
      <Modal visible={renameTarget !== null} transparent animationType="fade">
        <View style={styles.overlay}>
          <View style={styles.modal}>
            <Text style={styles.modalTitle}>{t('workstations.renameTitle')}</Text>
            <TextInput
              style={styles.input}
              value={renameText}
              onChangeText={setRenameText}
              autoFocus
              selectTextOnFocus
              placeholder={t('workstations.namePlaceholder')}
              placeholderTextColor="#475569"
              returnKeyType="done"
              onSubmitEditing={commitRename}
            />
            <View style={styles.modalButtons}>
              <TouchableOpacity onPress={() => setRenameTarget(null)} style={styles.modalBtn}>
                <Text style={styles.modalBtnText}>{t('common.cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={commitRename} style={[styles.modalBtn, styles.modalBtnPrimary]}>
                <Text style={[styles.modalBtnText, styles.modalBtnPrimaryText]}>{t('common.save')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Remove-active prompt */}
      <Modal visible={removeTarget !== null} transparent animationType="fade">
        <View style={styles.overlay}>
          <View style={styles.modal}>
            <Text style={styles.modalTitle}>{t('workstations.removeActiveTitle')}</Text>
            <Text style={styles.modalBody}>
              {t('workstations.removeActiveMessage', { name: removeTarget ? displayName(removeTarget) : '' })}
            </Text>

            {others.length > 0 && (
              <TouchableOpacity
                style={styles.choiceBtn}
                onPress={() => handleRemoveActiveChoice('switch')}
              >
                <Text style={styles.choiceBtnText}>{t('workstations.switchToExisting')}</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={styles.choiceBtn}
              onPress={() => handleRemoveActiveChoice('link-new')}
            >
              <Text style={styles.choiceBtnText}>{t('workstations.linkNewWorkstation')}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.checkRow}
              onPress={() => setRememberChoice(!rememberChoice)}
              activeOpacity={0.7}
            >
              <View style={[styles.checkbox, rememberChoice && styles.checkboxChecked]}>
                {rememberChoice && <Text style={styles.checkmark}>✓</Text>}
              </View>
              <Text style={styles.checkLabel}>{t('workstations.rememberChoice')}</Text>
            </TouchableOpacity>

            <TouchableOpacity onPress={() => setRemoveTarget(null)} style={styles.cancelBtn}>
              <Text style={styles.cancelBtnText}>{t('common.cancel')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0f172a' },
  center: { flex: 1, backgroundColor: '#0f172a', justifyContent: 'center', alignItems: 'center' },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  rowLeft: { flexDirection: 'row', alignItems: 'center', gap: 14, flex: 1 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#334155' },
  dotActive: { backgroundColor: '#6366f1' },
  name: { color: '#e2e8f0', fontSize: 16, fontWeight: '500' },
  meta: { color: '#64748b', fontSize: 12, marginTop: 2 },
  chevron: { color: '#475569', fontSize: 18 },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: '#1e293b', marginLeft: 20 },
  empty: { color: '#475569', textAlign: 'center', marginTop: 48, fontSize: 14 },

  addBtn: {
    margin: 20,
    padding: 14,
    backgroundColor: '#1e293b',
    borderRadius: 10,
    alignItems: 'center',
  },
  addBtnText: { color: '#6366f1', fontSize: 15, fontWeight: '600' },

  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modal: { backgroundColor: '#1e293b', borderRadius: 16, padding: 24, width: '100%', gap: 16 },
  modalTitle: { color: '#e2e8f0', fontSize: 17, fontWeight: '700' },
  modalBody: { color: '#94a3b8', fontSize: 14, lineHeight: 20 },
  input: {
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 8,
    color: '#e2e8f0',
    fontSize: 15,
    padding: 12,
  },
  modalButtons: { flexDirection: 'row', gap: 10 },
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

  choiceBtn: { padding: 14, backgroundColor: '#0f172a', borderRadius: 8, alignItems: 'center' },
  choiceBtnText: { color: '#e2e8f0', fontSize: 15 },

  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  checkbox: {
    width: 20, height: 20, borderRadius: 4, borderWidth: 1.5,
    borderColor: '#475569', justifyContent: 'center', alignItems: 'center',
  },
  checkboxChecked: { backgroundColor: '#6366f1', borderColor: '#6366f1' },
  checkmark: { color: '#fff', fontSize: 12, fontWeight: '700' },
  checkLabel: { color: '#94a3b8', fontSize: 14 },

  cancelBtn: { alignItems: 'center', padding: 8 },
  cancelBtnText: { color: '#475569', fontSize: 14 },
});
