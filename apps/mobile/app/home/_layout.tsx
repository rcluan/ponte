import { useEffect } from 'react';
import { Pressable, Text } from 'react-native';
import { Tabs, router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { getLinkedWorkstation } from '../../src/storage';
import * as wsClient from '../../src/ws-client';

export default function TabLayout() {
  const { t } = useTranslation();

  useEffect(() => {
    getLinkedWorkstation().then((linked) => {
      if (linked) wsClient.connect(linked.api, linked.workstationId);
    });
  }, []);

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: '#0f172a' },
        headerTintColor: '#fff',
        tabBarStyle: { backgroundColor: '#0f172a', borderTopColor: '#1e293b' },
        tabBarActiveTintColor: '#6366f1',
        tabBarInactiveTintColor: '#475569',
        tabBarLabelStyle: { fontSize: 10 },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('tabs.workstation'),
          tabBarLabel: t('tabs.workstation'),
          tabBarIcon: ({ color }) => <Text style={{ fontSize: 16, color }}>💻</Text>,
        }}
      />
      <Tabs.Screen
        name="workstations"
        options={{
          title: t('tabs.availableWorkstations'),
          tabBarLabel: t('tabs.availableWorkstations'),
          tabBarIcon: ({ color }) => <Text style={{ fontSize: 16, color }}>🖥</Text>,
          headerRight: () => (
            <Pressable
              onPress={() => router.push('/settings')}
              style={{ padding: 8, marginRight: 4 }}
            >
              <Text style={{ color: '#6366f1', fontSize: 16 }}>⚙</Text>
            </Pressable>
          ),
        }}
      />
    </Tabs>
  );
}
