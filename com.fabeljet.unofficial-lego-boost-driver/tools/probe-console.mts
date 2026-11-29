// Terminal front end for the hardware probe. Run from the app directory:
//   node tools/probe-console.mts
// It enables the probe, starts `homey app run --remote`, shows instructions on screen, lets you pick answers,
// and saves everything to probe-output/ (git-ignored). Uses only erasable TypeScript so Node can run it directly.
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as readline from 'node:readline';

const appDir = path.resolve(import.meta.dirname, '..');
const configPath = path.join(appDir, 'probe', 'config.ts');
const outDir = path.join(appDir, 'probe-output');
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const rawLog = fs.createWriteStream(path.join(outDir, `run-${stamp}.log`));
const resultsPath = path.join(outDir, `results-${stamp}.json`);

const c = (n: number, s: string) => `\x1b[${n}m${s}\x1b[0m`;
const dim = (s: string) => c(90, s), yellow = (s: string) => c(33, s), green = (s: string) => c(32, s), bold = (s: string) => c(1, s), cyan = (s: string) => c(36, s), red = (s: string) => c(31, s);

fs.mkdirSync(outDir, { recursive: true });
const originalConfig = fs.readFileSync(configPath, 'utf8');
const restore = () => { try { fs.writeFileSync(configPath, originalConfig); } catch { /* ignore */ } };
fs.writeFileSync(configPath, originalConfig.replace('export const PROBE_ENABLED = false', 'export const PROBE_ENABLED = true'));

let child: ReturnType<typeof spawn> | null = null;
const shutdown = (code: number) => { child?.kill('SIGINT'); restore(); setTimeout(() => process.exit(code), 500); };
process.on('SIGINT', () => shutdown(130));
process.on('SIGTERM', () => shutdown(143));
process.on('SIGHUP', () => shutdown(129));
process.on('exit', restore);

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const question = (q: string) => new Promise<string>(res => rl.question(q, res));

interface Ev { seq: number; kind: string; text: string; data?: any }
let info: { localAddress: string; ifaces: string[]; port: number; token: string } | null = null;
let announced = false;

console.log(bold('LEGO Boost hardware probe'));
console.log(dim('Building and uploading the app to the Homey (about 20 s)...'));

child = spawn('homey', ['app', 'run', '--remote'], { cwd: appDir, stdio: ['ignore', 'pipe', 'pipe'] });
const onData = (buf: Buffer) => {
  for (const line of buf.toString().split(/\r?\n/)) {
    if (!line) continue;
    rawLog.write(`${new Date().toISOString()} ${line}\n`);
    const m = line.match(/PROBE-CONSOLE (\{.*\})/);
    if (m && !info) { info = JSON.parse(m[1]); void connect(); }
    else if (/✓|✖|crashed|CreateClientError/.test(line)) console.log(dim(line.replace(/\x1b\[[0-9;]*m/g, '')));
  }
};
child.stdout!.on('data', onData);
child.stderr!.on('data', onData);
child.on('exit', code => { if (!announced) { console.log(red(`homey app run exited (${code}) before the probe started. See ${rawLog.path}`)); shutdown(1); } });

async function candidates(): Promise<string[]> {
  const hosts = new Set<string>();
  const add = (h?: string) => { if (h) hosts.add(h.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/:\d+$/, '')); };
  add(info!.localAddress);
  info!.ifaces.forEach(add);
  try {
    const s = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.athom-cli', 'settings.json'), 'utf8'));
    add(s.activeHomey?.localUrl); add(s.activeHomey?.localUrlSecure);
  } catch { /* ignore */ }
  return [...hosts];
}

async function connect() {
  let base = '';
  for (const host of await candidates()) {
    const url = `http://${host}:${info!.port}`;
    try {
      const r = await fetch(`${url}/state?since=0&t=${info!.token}`, { signal: AbortSignal.timeout(4000) });
      if (r.ok) { base = url; break; }
    } catch { /* try next */ }
  }
  if (!base) {
    console.log(red('Could not reach the probe over the network. Tried: ' + (await candidates()).join(', ')));
    console.log(dim('The Homey app runs on the Homey; the PC must reach its port. See the raw log for the address.'));
    return shutdown(1);
  }
  announced = true;
  console.log(green(`Connected to the probe at ${base}`));
  await loop(base);
}

async function loop(base: string) {
  let since = 0, seenPrompt = 0;
  const results: any[] = [];
  const save = () => fs.writeFileSync(resultsPath, JSON.stringify(results, null, 2));
  for (;;) {
    let state: { events: Ev[]; prompt: { id: number; text: string; choices: string[] } | null };
    try {
      const r = await fetch(`${base}/state?since=${since}&seenPrompt=${seenPrompt}&t=${info!.token}`, { signal: AbortSignal.timeout(30000) });
      state = await r.json() as any;
    } catch {
      console.log(dim('(probe connection closed)'));
      break;
    }
    for (const e of state.events) {
      since = e.seq;
      if (e.kind === 'status') console.log(yellow(`• ${e.text}`));
      else if (e.kind === 'info') console.log(dim(`  ${e.text}`));
      else if (e.kind === 'result') { results.push(e.data ?? { step: e.text }); save(); }
      else if (e.kind === 'done') { console.log(bold(e.text)); save(); console.log(`Results: ${resultsPath}\nRaw log: ${rawLog.path}`); return shutdown(0); }
    }
    const p = state.prompt;
    if (p && p.id !== seenPrompt) {
      seenPrompt = p.id;
      console.log('\n' + bold(cyan(p.text)));
      p.choices.forEach((ch, i) => console.log(`  ${i + 1}) ${ch}`));
      for (;;) {
        const ans = (await question(dim('  choose a number, optionally followed by a note > '))).trim();
        const m = ans.match(/^(\d+)\s*(.*)$/);
        const idx = m ? Number(m[1]) - 1 : -1;
        if (idx < 0 || idx >= p.choices.length) { console.log(red('  not a valid choice')); continue; }
        try {
          const res = await fetch(`${base}/answer?t=${info!.token}`, { method: 'POST', body: JSON.stringify({ id: p.id, choice: p.choices[idx], note: m![2] || undefined }) });
          if (!res.ok) console.log(red('  (the probe no longer waits for this question)'));
        } catch { console.log(red('  (the probe has stopped)')); }
        break;
      }
    }
  }
  shutdown(0);
}
