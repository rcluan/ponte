import { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { getRemoveActivePreference, setRemoveActivePreference } from '../src/storage';
import type { RemoveActivePreference } from '../src/storage';

export default function SettingsScreen() {
  const { t } = useTranslation();
  const [pref, setPref] = useState<RemoveActivePreference>('ask');

  const OPTIONS: { value: RemoveActivePreference; label: string; description: string }[] = [
    {
      value: 'ask',
      label: t('settings.askEveryTime'),
      description: t('settings.askEveryTimeDesc'),
    },
    {
      value: 'switch',
      label: t('settings.switchToExisting'),
      description: t('settings.switchToExistingDesc'),
    },
    {
      value: 'link-new',
      label: t('settings.linkNewWorkstation'),
      description: t('settings.linkNewWorkstationDesc'),
    },
  ];

  useEffect(() => {
    getRemoveActivePreference().then(setPref);
  }, []);

  async function select(value: RemoveActivePreference) {
    setPref(value);
    await setRemoveActivePreference(value);
  }

  return (
    <View style={styles.container}>
      <Text style={styles.sectionHeader}>{t('settings.removeActiveHeader')}</Text>
      <View style={styles.section}>
        {OPTIONS.map((opt, i) => (
          <TouchableOpacity
            key={opt.value}
            style={[styles.option, i < OPTIONS.length - 1 && styles.optionBorder]}
            onPress={() => select(opt.value)}
            activeOpacity={0.7}
          >
            <View style={styles.optionText}>
              <Text style={styles.optionLabel}>{opt.label}</Text>
              <Text style={styles.optionDesc}>{opt.description}</Text>
            </View>
            <View style={[styles.radio, pref === opt.value && styles.radioSelected]}>
              {pref === opt.value && <View style={styles.radioDot} />}
            </View>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0f172a', padding: 20 },
  sectionHeader: {
    color: '#64748b',
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 8,
    marginLeft: 4,
  },
  section: {
    backgroundColor: '#1e293b',
    borderRadius: 12,
    overflow: 'hidden',
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    gap: 12,
  },
  optionBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#334155',
  },
  optionText: { flex: 1, gap: 3 },
  optionLabel: { color: '#e2e8f0', fontSize: 15 },
  optionDesc: { color: '#64748b', fontSize: 12 },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#475569',
    justifyContent: 'center',
    alignItems: 'center',
  },
  radioSelected: { borderColor: '#6366f1' },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#6366f1' },
});
