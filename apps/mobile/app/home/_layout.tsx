import { useEffect } from 'react';
import { Pressable, Text } from 'react-native';
import { Tabs, router } from 'expo-router';
import { getLinkedWorkstation } from '../../src/storage';
import * as wsClient from '../../src/ws-client';

export default function TabLayout() {
  useEffect(() => {
    getLinkedWorkstation().then((linked) => {
      if (!linked) {
        router.replace('/link');
      } else {
        wsClient.connect(linked.api, linked.workstationId);
      }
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
          title: 'Workstation',
          tabBarLabel: 'Workstation',
          tabBarIcon: ({ color }) => <Text style={{ fontSize: 16, color }}>💻</Text>,
        }}
      />
      <Tabs.Screen
        name="workstations"
        options={{
          title: 'Available Workstations',
          tabBarLabel: 'Available Workstations',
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
