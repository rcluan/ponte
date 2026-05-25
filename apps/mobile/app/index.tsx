import { useEffect } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { router } from 'expo-router';
import { getLinkedWorkstation } from '../src/storage';
import * as wsClient from '../src/ws-client';

export default function IndexScreen() {
  useEffect(() => {
    getLinkedWorkstation().then((linked) => {
      if (linked) {
        wsClient.connect(linked.api, linked.workstationId);
        router.replace('/browser');
      } else {
        router.replace('/link');
      }
    });
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: '#0f172a', justifyContent: 'center', alignItems: 'center' }}>
      <ActivityIndicator color="#6366f1" size="large" />
    </View>
  );
}
