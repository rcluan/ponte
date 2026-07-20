import { useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import type { TerminalOutputMessage, EditorSessionEndMessage } from '@ponte/shared';
import * as wsClient from '../src/ws-client';
import { TERMINAL_HTML } from '../src/terminal-html';

const TOOLBAR_ROW_HEIGHT = 40;
const TOOLBAR_HEIGHT = TOOLBAR_ROW_HEIGHT * 2;

function generateSessionId(): string {
  return `edit_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export default function EditorScreen() {
  const { path: filePath, name } = useLocalSearchParams<{ path: string; name?: string }>();
  const navigation = useNavigation();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const sessionId = useRef(generateSessionId()).current;
  const startedRef = useRef(false);
  const dimsRef = useRef<{ cols: number; rows: number } | null>(null);

  useEffect(() => {
    if (name) navigation.setOptions({ title: name });
  }, [name]);

  function tryStart() {
    if (startedRef.current) return;
    if (dimsRef.current === null) return;
    startedRef.current = true;
    wsClient.send({
      type: 'EditorSessionStart',
      sessionId,
      path: filePath,
      cols: dimsRef.current.cols,
      rows: dimsRef.current.rows,
    });
  }

  function postToIframe(msg: object) {
    iframeRef.current?.contentWindow?.postMessage(JSON.stringify(msg), '*');
  }

  useEffect(() => {
    const unsub = wsClient.onMessage((msg) => {
      if (msg.type === 'TerminalOutput') {
        const { sessionId: sid, data } = msg as TerminalOutputMessage;
        if (sid !== sessionId) return;
        postToIframe({ type: 'output', data });
      } else if (msg.type === 'EditorSessionEnd') {
        const { sessionId: sid, error } = msg as EditorSessionEndMessage;
        if (sid !== sessionId) return;
        startedRef.current = false;
        if (error) {
          window.alert(error);
        }
        router.back();
      }
    });

    function handleMessage(event: MessageEvent) {
      let msg: { type: string; data?: string; cols?: number; rows?: number };
      try {
        msg = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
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

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      unsub();
      if (startedRef.current) {
        wsClient.send({ type: 'TerminalSessionStop', sessionId });
      }
    };
  }, []);

  function sendKeys(data: string) {
    if (!startedRef.current) return;
    wsClient.send({ type: 'TerminalInput', sessionId, data });
  }

  function confirmDiscard() {
    if (window.confirm('Discard changes? Any unsaved changes will be lost.')) {
      sendKeys('\x1b:q!\r');
    }
  }

  return (
    <View style={styles.container}>
      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
      <iframe
        ref={iframeRef as React.RefObject<HTMLIFrameElement>}
        srcDoc={TERMINAL_HTML}
        style={styles.iframe as unknown as React.CSSProperties}
        title="Editor"
      />
      <View style={styles.toolbar}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.toolbarRow}
          contentContainerStyle={styles.toolbarRowContent}
        >
          <Pressable style={styles.toolbarBtn} onPress={() => sendKeys('\x1b')}>
            <Text style={styles.toolbarBtnText}>Esc</Text>
          </Pressable>
          <Pressable style={styles.toolbarBtn} onPress={() => sendKeys('i')}>
            <Text style={styles.toolbarBtnText}>Insert</Text>
          </Pressable>
          <Pressable style={styles.toolbarBtn} onPress={() => sendKeys('\x1b:')}>
            <Text style={styles.toolbarBtnText}>:</Text>
          </Pressable>
          <Pressable style={styles.toolbarBtn} onPress={() => sendKeys('\x1b[A')}>
            <Text style={styles.toolbarBtnText}>↑</Text>
          </Pressable>
          <Pressable style={styles.toolbarBtn} onPress={() => sendKeys('\x1b[B')}>
            <Text style={styles.toolbarBtnText}>↓</Text>
          </Pressable>
          <Pressable style={styles.toolbarBtn} onPress={() => sendKeys('\x1b[D')}>
            <Text style={styles.toolbarBtnText}>←</Text>
          </Pressable>
          <Pressable style={styles.toolbarBtn} onPress={() => sendKeys('\x1b[C')}>
            <Text style={styles.toolbarBtnText}>→</Text>
          </Pressable>
        </ScrollView>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.toolbarRow}
          contentContainerStyle={styles.toolbarRowContent}
        >
          <Pressable style={styles.toolbarBtn} onPress={() => sendKeys('\x1bu')}>
            <Text style={styles.toolbarBtnText}>Undo</Text>
          </Pressable>
          <Pressable style={styles.toolbarBtn} onPress={() => sendKeys('\x1bdd')}>
            <Text style={styles.toolbarBtnText}>Del Ln</Text>
          </Pressable>
          <Pressable style={styles.toolbarBtn} onPress={() => sendKeys('\x1b:w\r')}>
            <Text style={styles.toolbarBtnText}>Save</Text>
          </Pressable>
          <Pressable style={[styles.toolbarBtn, styles.toolbarBtnPrimary]} onPress={() => sendKeys('\x1b:wq\r')}>
            <Text style={styles.toolbarBtnText}>Save &amp; Exit</Text>
          </Pressable>
          <Pressable style={[styles.toolbarBtn, styles.toolbarBtnDanger]} onPress={confirmDiscard}>
            <Text style={styles.toolbarBtnText}>Discard</Text>
          </Pressable>
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0f172a' },
  iframe: {
    flex: 1,
    border: 'none',
    backgroundColor: '#0f172a',
    width: '100%',
  },
  toolbar: {
    height: TOOLBAR_HEIGHT,
    backgroundColor: '#1e293b',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#334155',
  },
  toolbarRow: {
    height: TOOLBAR_ROW_HEIGHT,
  },
  toolbarRowContent: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    gap: 6,
  },
  toolbarBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: '#334155',
    justifyContent: 'center',
    alignItems: 'center',
  },
  toolbarBtnPrimary: { backgroundColor: '#4338ca' },
  toolbarBtnDanger: { backgroundColor: '#7f1d1d' },
  toolbarBtnText: {
    color: '#e2e8f0',
    fontSize: 13,
    fontFamily: 'monospace',
    fontWeight: '600',
  },
});
