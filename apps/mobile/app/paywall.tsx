import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';

const FEATURES = ['paywall.feature1', 'paywall.feature2', 'paywall.feature3'] as const;

export default function PaywallScreen() {
  const { t } = useTranslation();

  return (
    <View style={styles.container}>
      <View style={styles.card}>
        <Text style={styles.badge}>{t('paywall.badge')}</Text>
        <Text style={styles.title}>{t('paywall.title')}</Text>
        <Text style={styles.subtitle}>{t('paywall.subtitle')}</Text>

        <View style={styles.features}>
          {FEATURES.map((key) => (
            <View key={key} style={styles.featureRow}>
              <Text style={styles.check}>✓</Text>
              <Text style={styles.featureText}>{t(key)}</Text>
            </View>
          ))}
        </View>

        <Pressable style={styles.ctaBtn} disabled>
          <Text style={styles.ctaBtnText}>{t('paywall.cta')}</Text>
        </Pressable>

        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backBtnText}>{t('paywall.back')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0f172a',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    backgroundColor: '#1e293b',
    borderRadius: 20,
    padding: 28,
    gap: 20,
    alignItems: 'center',
  },
  badge: {
    backgroundColor: '#312e81',
    color: '#a5b4fc',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    textTransform: 'uppercase',
  },
  title: {
    color: '#e2e8f0',
    fontSize: 26,
    fontWeight: '700',
    textAlign: 'center',
  },
  subtitle: {
    color: '#94a3b8',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  features: { width: '100%', gap: 12 },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  check: { color: '#6366f1', fontSize: 16, fontWeight: '700', width: 20 },
  featureText: { color: '#cbd5e1', fontSize: 15, flex: 1 },
  ctaBtn: {
    width: '100%',
    backgroundColor: '#4338ca',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    opacity: 0.6,
  },
  ctaBtnText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  backBtn: { paddingVertical: 8 },
  backBtnText: { color: '#475569', fontSize: 14 },
});
