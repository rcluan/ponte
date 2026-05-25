import { useState } from 'react';
import { StyleSheet, View, Text, TouchableOpacity } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { router } from 'expo-router';
import { saveLinkedWorkstation } from '../src/storage';
import * as wsClient from '../src/ws-client';

interface QrPayload {
  workstationId: string;
  api: string;
}

export default function LinkScreen() {
  const [permission, requestPermission] = useCameraPermissions();
  const [scanned, setScanned] = useState(false);

  async function handleScan({ data }: { data: string }) {
    if (scanned) return;
    setScanned(true);

    let payload: QrPayload;
    try {
      payload = JSON.parse(data) as QrPayload;
    } catch {
      setScanned(false);
      return;
    }

    if (!payload.workstationId || !payload.api) {
      setScanned(false);
      return;
    }

    await saveLinkedWorkstation(payload);
    wsClient.connect(payload.api, payload.workstationId);
    router.replace('/browser');
  }

  if (!permission) {
    return <View style={styles.container} />;
  }

  if (!permission.granted) {
    return (
      <View style={styles.container}>
        <Text style={styles.text}>Camera access is required to scan the QR code</Text>
        <TouchableOpacity style={styles.button} onPress={requestPermission}>
          <Text style={styles.buttonText}>Grant Permission</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.text}>Scan the QR code shown in your desktop app</Text>
      <CameraView
        style={styles.camera}
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={scanned ? undefined : handleScan}
      />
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
  },
  camera: {
    width: 280,
    height: 280,
    borderRadius: 12,
    overflow: 'hidden',
  },
  text: {
    color: '#cbd5e1',
    textAlign: 'center',
    marginBottom: 24,
    fontSize: 16,
  },
  button: {
    backgroundColor: '#6366f1',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
  },
  buttonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
  },
});
