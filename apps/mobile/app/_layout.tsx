import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

export default function RootLayout() {
  return (
    <>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: '#0f172a' },
          headerTintColor: '#ffffff',
          contentStyle: { backgroundColor: '#0f172a' },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="link" options={{ title: 'Link Workstation' }} />
        <Stack.Screen name="browser" options={{ title: 'Files' }} />
        <Stack.Screen name="workstations" options={{ title: 'Workstations' }} />
        <Stack.Screen name="workstation" options={{ title: 'Workstation Info' }} />
        <Stack.Screen name="settings" options={{ title: 'Settings' }} />
        <Stack.Screen name="viewer" options={{ title: 'Preview' }} />
        <Stack.Screen name="editor" options={{ title: 'Editor' }} />
        <Stack.Screen name="terminal" options={{ title: 'Terminal' }} />
      </Stack>
    </>
  );
}
