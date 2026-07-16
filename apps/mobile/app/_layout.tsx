import 'react-native-get-random-values';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useTranslation } from 'react-i18next';
import '../src/i18n';

export default function RootLayout() {
  const { t } = useTranslation();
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
        <Stack.Screen name="home" options={{ headerShown: false }} />
        <Stack.Screen name="link" options={{ title: t('screens.linkWorkstation') }} />
        <Stack.Screen name="workstation" options={{ title: t('screens.workstationInfo') }} />
        <Stack.Screen name="settings" options={{ title: t('screens.settings') }} />
        <Stack.Screen name="viewer" options={{ title: t('screens.preview') }} />
        <Stack.Screen name="editor" options={{ title: t('screens.editor') }} />
        <Stack.Screen name="terminal" options={{ title: t('screens.terminal') }} />
        <Stack.Screen name="auth" options={{ title: t('screens.auth') }} />
        <Stack.Screen name="paywall" options={{ title: t('screens.paywall') }} />
      </Stack>
    </>
  );
}
