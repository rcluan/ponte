import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useNavigation } from 'expo-router';

export default function ViewerScreen() {
  const { uri, name } = useLocalSearchParams<{ uri: string; name: string }>();
  const navigation = useNavigation();

  useEffect(() => {
    if (name) navigation.setOptions({ title: name });
  }, [name]);

  return (
    <View style={styles.container}>
      <iframe
        src={uri}
        style={styles.iframe as unknown as React.CSSProperties}
        title={name ?? 'File viewer'}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0f172a' },
  iframe: {
    flex: 1,
    border: 'none',
    width: '100%',
    height: '100%',
  },
});
