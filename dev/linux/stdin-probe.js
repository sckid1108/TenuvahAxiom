// txiki 26.6.0 on Linux: a child's stdin WritableStream delivered the first write, then that write never settled and
// every later write waited behind it, so Linux builds up to 0.1.4 sent requests through a FIFO the worker made
// (calc_helper --serve --fifo). Fixed in txiki 26.11.0; 0.1.5 removed the FIFO and uses stdin everywhere.
// OK below = still fine; FAIL = the bug is back (the app's worker would hang on Linux). Re-run on a TinyJS/txiki upgrade:
//   dev/tinyjs-0.78.0-linux/bin/tjs run dev/linux/stdin-probe.js [python3]
// 2026-11-07: txiki 26.6.0 (TinyJS 0.58.1) FAIL "got one | EOF | TIMEOUT"; txiki 26.11.0 (0.72.0, and 0.76.1 on 2026-11-26) OK, incl. a 9 KB write.
const py = tjs.args[tjs.args.length - 1].endsWith('.js') ? 'python3' : tjs.args[tjs.args.length - 1];
const code = 'import sys\nprint("ready", flush=True)\nfor line in sys.stdin:\n    print("got " + line.strip()[:20] + " len " + str(len(line)), flush=True)\n';
const enc = new TextEncoder(), dec = new TextDecoder();
const keepAlive = setInterval(() => {}, 1000);

async function trial(name, makeWrite) {
  const child = tjs.spawn([py, '-u', '-c', code], { stdin: 'pipe', stdout: 'pipe', stderr: 'inherit' });
  const reader = child.stdout.getReader();
  let buf = '';
  const line = async () => {
    const t = setTimeout(() => { buf += 'TIMEOUT\n'; child.kill(); }, 3000);
    for (;;) {
      const i = buf.indexOf('\n');
      if (i >= 0) { clearTimeout(t); const l = buf.slice(0, i); buf = buf.slice(i + 1); return l; }
      const { value, done } = await reader.read();
      if (done) { clearTimeout(t); return 'EOF'; }
      buf += dec.decode(value, { stream: true });
    }
  };
  await line(); // ready
  const write = await makeWrite(child);
  const got = [];
  for (const msg of ['one', 'two', 'x'.repeat(9000)]) { write(enc.encode(msg + '\n')); got.push(await line()); }
  console.log(name.padEnd(28), got.every((g) => g.startsWith('got')) ? 'OK  ' : 'FAIL', got.join(' | '));
  try { child.kill(); } catch {}
}

await trial('stdin WritableStream', (c) => { const w = c.stdin.getWriter(); return (b) => w.write(b); });
// (/proc/<pid>/fd/0 can't be reopened: libuv's "pipe" is a socketpair, ENXIO; that's why the old workaround was a FIFO.)
clearInterval(keepAlive);
