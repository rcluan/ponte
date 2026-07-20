import { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import type { TerminalOutputMessage, TerminalSessionEndMessage } from '@ponte/shared';
import * as wsClient from '../src/ws-client';
import { getLinkedWorkstation } from '../src/storage';
import { TERMINAL_HTML } from '../src/terminal-html';

const TOOLBAR_HEIGHT = 44;

function generateSessionId(): string {
  return `term_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export default function TerminalScreen() {
  const { cwd } = useLocalSearchParams<{ cwd?: string }>();
  const iframeRef = useRef<HTMLIFrameElement>(null);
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

  function postToIframe(msg: object) {
    iframeRef.current?.contentWindow?.postMessage(JSON.stringify(msg), '*');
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
        postToIframe({ type: 'output', data });
      } else if (msg.type === 'TerminalSessionEnd') {
        const { sessionId: sid, exitCode } = msg as TerminalSessionEndMessage;
        if (sid !== sessionId) return;
        const suffix = exitCode != null ? ` with code ${exitCode}` : '';
        postToIframe({ type: 'output', data: `\r\n\x1b[90m[process exited${suffix}]\x1b[0m\r\n` });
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
          wsClient.send({
            type: 'TerminalResize',
            sessionId,
            cols: dimsRef.current.cols,
            rows: dimsRef.current.rows,
          });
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

  function sendControl(data: string) {
    if (!startedRef.current) return;
    wsClient.send({ type: 'TerminalInput', sessionId, data });
  }

  return (
    <View style={styles.container}>
      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
      <iframe
        ref={iframeRef as React.RefObject<HTMLIFrameElement>}
        srcDoc={TERMINAL_HTML}
        style={styles.iframe as unknown as React.CSSProperties}
        title="Terminal"
      />
      <View style={styles.toolbar}>
        <Pressable style={styles.toolbarBtn} onPress={() => sendControl('\x0c')}>
          <Text style={styles.toolbarBtnText}>Clear</Text>
        </Pressable>
        <Pressable style={styles.toolbarBtn} onPress={() => sendControl('\x03')}>
          <Text style={styles.toolbarBtnText}>Ctrl+C</Text>
        </Pressable>
        <Pressable style={styles.toolbarBtn} onPress={() => sendControl('\x04')}>
          <Text style={styles.toolbarBtnText}>Ctrl+D</Text>
        </Pressable>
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 8,
    backgroundColor: '#1e293b',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#334155',
  },
  toolbarBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: '#334155',
  },
  toolbarBtnText: {
    color: '#e2e8f0',
    fontSize: 13,
    fontFamily: 'monospace',
    fontWeight: '600',
  },
});
