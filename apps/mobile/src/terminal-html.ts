// Self-contained HTML page hosting an xterm.js terminal, loaded into a
// WebView via `source={{ html: TERMINAL_HTML }}`. Communicates with the
// React Native side via window.postMessage / ReactNativeWebView.postMessage.
//
// Bridge protocol (WebView -> RN):
//   { type: 'ready', cols, rows }   - terminal initialized and sized
//   { type: 'input', data }         - user typed/pasted data
//   { type: 'resize', cols, rows }  - viewport resized, re-fit
//
// Bridge protocol (RN -> WebView):
//   { type: 'output', data }        - PTY output to render
export const TERMINAL_HTML = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/xterm@5.3.0/css/xterm.css" />
  <style>
    html, body { margin: 0; padding: 0; height: 100%; background: #0f172a; overflow: hidden; }
    #terminal { height: 100%; width: 100%; box-sizing: border-box; padding: 4px; }
    .xterm-viewport::-webkit-scrollbar { width: 0; }
  </style>
</head>
<body>
  <div id="terminal"></div>
  <script src="https://cdn.jsdelivr.net/npm/xterm@5.3.0/lib/xterm.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/xterm-addon-fit@0.8.0/lib/xterm-addon-fit.js"></script>
  <script>
    function post(msg) {
      var data = JSON.stringify(msg);
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(data);
      } else {
        window.parent.postMessage(data, '*');
      }
    }

    var term = new Terminal({
      cursorBlink: true,
      fontSize: 13,
      scrollback: 2000,
      fontFamily: 'Menlo, Monaco, "Courier New", monospace',
      theme: {
        background: '#0f172a',
        foreground: '#e2e8f0',
        cursor: '#6366f1',
      },
    });

    var fitAddon = new FitAddon.FitAddon();
    term.loadAddon(fitAddon);
    term.open(document.getElementById('terminal'));

    function fit() {
      try {
        fitAddon.fit();
      } catch (e) {}
    }

    fit();
    term.focus();
    post({ type: 'ready', cols: term.cols, rows: term.rows });

    term.onData(function (data) {
      post({ type: 'input', data: data });
    });

    var resizeTimer = null;
    function scheduleResize() {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        fit();
        term.scrollToBottom();
        post({ type: 'resize', cols: term.cols, rows: term.rows });
      }, 100);
    }

    window.addEventListener('resize', scheduleResize);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', scheduleResize);
    }

    document.getElementById('terminal').addEventListener('click', function () {
      term.focus();
    });

    function handleMessage(event) {
      var msg;
      try {
        msg = JSON.parse(event.data);
      } catch (e) {
        return;
      }
      if (msg.type === 'output') {
        term.write(msg.data);
      }
    }

    document.addEventListener('message', handleMessage);
    window.addEventListener('message', handleMessage);
  </script>
</body>
</html>
`;
