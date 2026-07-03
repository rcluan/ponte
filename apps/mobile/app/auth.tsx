import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { getLinkedWorkstation, saveUserToken } from '../src/storage';

type Mode = 'signin' | 'register';
type Status = 'idle' | 'loading' | 'error';

export default function AuthScreen() {
  const { t } = useTranslation();
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  async function submit() {
    if (!email.trim() || !password) return;
    setStatus('loading');
    setErrorMsg('');

    try {
      const ws = await getLinkedWorkstation();
      if (!ws) throw new Error(t('auth.errorNoWorkstation'));

      const endpoint = mode === 'signin' ? '/auth/login' : '/auth/register';
      const res = await fetch(`${ws.api}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });

      const body = await res.json() as { token?: string; error?: string };

      if (!res.ok) {
        setStatus('error');
        setErrorMsg(body.error ?? t('auth.errorGeneric'));
        return;
      }

      const token = body.token!;
      await saveUserToken(token);

      const membershipRes = await fetch(`${ws.api}/me/membership`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const { plan } = await membershipRes.json() as { plan: 'free' | 'paid' };

      if (plan === 'paid') {
        router.replace('/link');
      } else {
        router.replace('/paywall');
      }
    } catch (err) {
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : t('auth.errorNetwork'));
    }
  }

  const isLoading = status === 'loading';

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.card}>
        <Text style={styles.title}>Ponte</Text>
        <Text style={styles.subtitle}>{t('auth.subtitle')}</Text>

        <View style={styles.tabs}>
          <Pressable
            style={[styles.tab, mode === 'signin' && styles.tabActive]}
            onPress={() => { setMode('signin'); setErrorMsg(''); }}
          >
            <Text style={[styles.tabText, mode === 'signin' && styles.tabTextActive]}>
              {t('auth.signIn')}
            </Text>
          </Pressable>
          <Pressable
            style={[styles.tab, mode === 'register' && styles.tabActive]}
            onPress={() => { setMode('register'); setErrorMsg(''); }}
          >
            <Text style={[styles.tabText, mode === 'register' && styles.tabTextActive]}>
              {t('auth.createAccount')}
            </Text>
          </Pressable>
        </View>

        <View style={styles.fields}>
          <TextInput
            style={styles.input}
            placeholder={t('auth.emailPlaceholder')}
            placeholderTextColor="#475569"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
            editable={!isLoading}
          />
          <TextInput
            style={styles.input}
            placeholder={t('auth.passwordPlaceholder')}
            placeholderTextColor="#475569"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
            editable={!isLoading}
          />
          {mode === 'register' && (
            <Text style={styles.hint}>{t('auth.passwordHint')}</Text>
          )}
        </View>

        {status === 'error' && (
          <Text style={styles.error}>{errorMsg}</Text>
        )}

        <Pressable
          style={[styles.btn, (isLoading || !email.trim() || !password) && styles.btnDisabled]}
          onPress={submit}
          disabled={isLoading || !email.trim() || !password}
        >
          {isLoading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.btnText}>{t('auth.continue')}</Text>
          )}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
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
  },
  title: {
    color: '#e2e8f0',
    fontSize: 28,
    fontWeight: '700',
    textAlign: 'center',
  },
  subtitle: {
    color: '#94a3b8',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  tabs: {
    flexDirection: 'row',
    backgroundColor: '#0f172a',
    borderRadius: 10,
    padding: 4,
  },
  tab: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
  },
  tabActive: { backgroundColor: '#6366f1' },
  tabText: { color: '#64748b', fontSize: 14, fontWeight: '600' },
  tabTextActive: { color: '#fff' },
  fields: { gap: 12 },
  input: {
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 10,
    color: '#e2e8f0',
    fontSize: 15,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  hint: { color: '#475569', fontSize: 12 },
  error: { color: '#f87171', fontSize: 13, textAlign: 'center' },
  btn: {
    backgroundColor: '#6366f1',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  btnDisabled: { opacity: 0.5 },
  btnText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
