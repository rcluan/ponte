import { useEffect, useRef } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { WebView } from 'react-native-webview';
import type { WebViewMessageEvent } from 'react-native-webview';
import type { TerminalOutputMessage, TerminalSessionEndMessage } from '@ponte/shared';
import * as wsClient from '../src/ws-client';
import { getLinkedWorkstation } from '../src/storage';
import { TERMINAL_HTML } from '../src/terminal-html';

function generateSessionId(): string {
  return `term_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export default function TerminalScreen() {
  const { cwd } = useLocalSearchParams<{ cwd?: string }>();
  const webViewRef = useRef<WebView>(null);
  const sessionId = useRef(generateSessionId()).current;
  const startedRef = useRef(false);
  const cwdRef = useRef<string | null>(cwd ?? null);
  const dimsRef = useRef<{ cols: number; rows: number } | null>(null);

  function tryStart() {
    if (startedRef.current) return;
    if (cwdRef.current === null || dimsRef.current === null) return;
    startedRef.current = true;
    wsClient.send({
      type: 'TerminalSessionStart',
      sessionId,
      cwd: cwdRef.current,
      cols: dimsRef.current.cols,
      rows: dimsRef.current.rows,
    });
  }

  useEffect(() => {
    if (cwdRef.current === null) {
      getLinkedWorkstation().then((linked) => {
        cwdRef.current = linked?.homeDirectory ?? '~';
        tryStart();
      });
    }

    const unsub = wsClient.onMessage((msg) => {
      if (msg.type === 'TerminalOutput') {
        const { sessionId: sid, data } = msg as TerminalOutputMessage;
        if (sid !== sessionId) return;
        webViewRef.current?.postMessage(JSON.stringify({ type: 'output', data }));
      } else if (msg.type === 'TerminalSessionEnd') {
        const { sessionId: sid, exitCode } = msg as TerminalSessionEndMessage;
        if (sid !== sessionId) return;
        const suffix = exitCode != null ? ` with code ${exitCode}` : '';
        webViewRef.current?.postMessage(
          JSON.stringify({
            type: 'output',
            data: `\r\n\x1b[90m[process exited${suffix}]\x1b[0m\r\n`,
          }),
        );
      }
    });

    return () => {
      unsub();
      if (startedRef.current) {
        wsClient.send({ type: 'TerminalSessionStop', sessionId });
      }
    };
  }, []);

  function handleMessage(event: WebViewMessageEvent) {
    let msg: { type: string; data?: string; cols?: number; rows?: number };
    try {
      msg = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }

    if (msg.type === 'ready') {
      dimsRef.current = { cols: msg.cols ?? 80, rows: msg.rows ?? 24 };
      tryStart();
    } else if (msg.type === 'input') {
      wsClient.send({ type: 'TerminalInput', sessionId, data: msg.data ?? '' });
    } else if (msg.type === 'resize') {
      dimsRef.current = { cols: msg.cols ?? 80, rows: msg.rows ?? 24 };
      if (startedRef.current) {
        wsClient.send({ type: 'TerminalResize', sessionId, cols: dimsRef.current.cols, rows: dimsRef.current.rows });
      }
    }
  }

  return (
    <View style={styles.container}>
      <WebView
        ref={webViewRef}
        source={{ html: TERMINAL_HTML }}
        style={styles.webview}
        onMessage={handleMessage}
        keyboardDisplayRequiresUserAction={false}
        hideKeyboardAccessoryView
        originWhitelist={['*']}
        startInLoadingState
        renderLoading={() => (
          <View style={styles.loading}>
            <ActivityIndicator color="#6366f1" size="large" />
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0f172a' },
  webview: { flex: 1, backgroundColor: '#0f172a' },
  loading: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#0f172a',
    justifyContent: 'center',
    alignItems: 'center',
  },
});
