import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import type { PairingResultMessage } from '@ponte/shared';
import { addLinkedWorkstation } from './storage';
import * as wsClient from './ws-client';

type Step = 'welcome' | 'scan' | 'connecting' | 'enter-code' | 'verifying' | 'error';

interface ScannedLink {
  workstationId: string;
  api: string;
}

interface Props {
  onLinked?: () => void;
}

export function LinkView({ onLinked }: Props) {
  const { t } = useTranslation();
  const [permission, requestPermission] = useCameraPermissions();
  const [step, setStep] = useState<Step>('welcome');
  const [scannedLink, setScannedLink] = useState<ScannedLink | null>(null);
  const [code, setCode] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const scannedRef = useRef(false);

  useEffect(() => {
    const unsub = wsClient.onMessage((msg) => {
      if (msg.type === 'PairingChallenge') {
        setStep('enter-code');
      } else if (msg.type === 'PairingResult') {
        const result = msg as PairingResultMessage;
        if (result.accepted && scannedLink) {
          addLinkedWorkstation({
            ...scannedLink,
            homeDirectory: result.homeDirectory ?? '',
            name: result.workstationName ?? scannedLink.workstationId,
          }).then(() => {
            if (onLinked) {
              onLinked();
            } else {
              router.replace('/home');
            }
          });
        } else {
          setErrorMsg(t('link.incorrectCode'));
          setCode('');
          setStep('enter-code');
        }
      }
    });
    return unsub;
  }, [scannedLink]);

  function handleScan({ data }: { data: string }) {
    if (scannedRef.current) return;
    scannedRef.current = true;

    let payload: ScannedLink;
    try {
      payload = JSON.parse(data) as ScannedLink;
    } catch {
      scannedRef.current = false;
      return;
    }

    if (!payload.workstationId || !payload.api) {
      scannedRef.current = false;
      return;
    }

    setScannedLink(payload);
    setStep('connecting');
    wsClient.connect(payload.api, payload.workstationId);

    const unsub = wsClient.onStatus((status) => {
      if (status === 'connected') {
        unsub();
        wsClient.send({ type: 'PairingRequest' });
      } else if (status === 'disconnected') {
        unsub();
        setErrorMsg(t('link.connectionError'));
        setStep('error');
      }
    });
  }

  function submitCode() {
    if (code.length !== 6) return;
    setStep('verifying');
    setErrorMsg('');
    wsClient.send({ type: 'PairingCodeSubmit', code });
  }

  function retry() {
    wsClient.disconnect();
    setScannedLink(null);
    setCode('');
    setErrorMsg('');
    scannedRef.current = false;
    setStep('welcome');
  }

  if (step === 'welcome') {
    return (
      <View style={styles.container}>
        <View style={styles.hero}>
          <Text style={styles.heroIcon}>💻</Text>
          <Text style={styles.heroTitle}>{t('link.headline')}</Text>
          <Text style={styles.heroSub}>{t('link.subheadline')}</Text>
        </View>
        <TouchableOpacity style={styles.button} onPress={() => setStep('scan')}>
          <Text style={styles.buttonText}>{t('link.cta')}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (!permission) return <View style={styles.container} />;

  if (!permission.granted) {
    return (
      <View style={styles.container}>
        <Text style={styles.text}>{t('link.cameraPermission')}</Text>
        <TouchableOpacity style={styles.button} onPress={requestPermission}>
          <Text style={styles.buttonText}>{t('link.grantPermission')}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (step === 'scan') {
    return (
      <View style={styles.container}>
        <Text style={styles.text}>{t('link.scanInstruction')}</Text>
        <CameraView
          style={styles.camera}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={handleScan}
        />
        <TouchableOpacity
          style={styles.linkBtn}
          onPress={() => { scannedRef.current = false; setStep('welcome'); }}
        >
          <Text style={styles.linkText}>{t('link.cancel')}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (step === 'connecting') {
    return (
      <View style={styles.container}>
        <ActivityIndicator color="#6366f1" size="large" />
        <Text style={styles.subtitle}>{t('link.connecting')}</Text>
      </View>
    );
  }

  if (step === 'enter-code' || step === 'verifying') {
    return (
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Text style={styles.title}>{t('link.enterCodeTitle')}</Text>
        <Text style={styles.text}>{t('link.enterCodeInstruction')}</Text>
        {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}
        <TextInput
          style={styles.codeInput}
          value={code}
          onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
          keyboardType="number-pad"
          maxLength={6}
          placeholder="------"
          placeholderTextColor="#334155"
          autoFocus
          editable={step === 'enter-code'}
        />
        <TouchableOpacity
          style={[styles.button, (code.length < 6 || step === 'verifying') && styles.buttonDisabled]}
          onPress={submitCode}
          disabled={code.length < 6 || step === 'verifying'}
        >
          {step === 'verifying' ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : (
            <Text style={styles.buttonText}>{t('link.confirm')}</Text>
          )}
        </TouchableOpacity>
        <TouchableOpacity onPress={retry} style={styles.linkBtn}>
          <Text style={styles.linkText}>{t('link.scanDifferent')}</Text>
        </TouchableOpacity>
      </KeyboardAvoidingView>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.errorTitle}>{t('link.connectionFailed')}</Text>
      <Text style={styles.text}>{errorMsg}</Text>
      <TouchableOpacity style={styles.button} onPress={retry}>
        <Text style={styles.buttonText}>{t('link.tryAgain')}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0f172a',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    gap: 16,
  },
  hero: { alignItems: 'center', gap: 16, paddingHorizontal: 8 },
  heroIcon: { fontSize: 64, marginBottom: 8 },
  heroTitle: {
    color: '#f1f5f9',
    fontSize: 28,
    fontWeight: '800',
    textAlign: 'center',
    lineHeight: 36,
    letterSpacing: -0.5,
  },
  heroSub: {
    color: '#64748b',
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 22,
  },
  camera: { width: 280, height: 280, borderRadius: 12, overflow: 'hidden' },
  title: { color: '#f1f5f9', fontSize: 20, fontWeight: '700' },
  text: { color: '#94a3b8', textAlign: 'center', fontSize: 14 },
  subtitle: { color: '#64748b', marginTop: 12, fontSize: 14 },
  error: { color: '#f87171', fontSize: 13, textAlign: 'center' },
  errorTitle: { color: '#f87171', fontSize: 18, fontWeight: '600' },
  codeInput: {
    backgroundColor: '#1e293b',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 12,
    color: '#6366f1',
    fontSize: 36,
    fontWeight: '700',
    letterSpacing: 12,
    textAlign: 'center',
    paddingHorizontal: 24,
    paddingVertical: 16,
    width: 240,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  button: {
    backgroundColor: '#6366f1',
    paddingHorizontal: 32,
    paddingVertical: 13,
    borderRadius: 8,
    minWidth: 160,
    alignItems: 'center',
  },
  buttonDisabled: { opacity: 0.4 },
  buttonText: { color: '#ffffff', fontSize: 15, fontWeight: '600' },
  linkBtn: { padding: 8 },
  linkText: { color: '#475569', fontSize: 13 },
});
