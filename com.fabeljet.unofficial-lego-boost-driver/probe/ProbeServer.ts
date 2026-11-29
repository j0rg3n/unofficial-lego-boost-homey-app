/* eslint-disable @typescript-eslint/no-explicit-any */
// Dev-only HTTP channel so a terminal app can show prompts and send answers to the probe running on the Homey.
// Protected by a random token that is printed in the app log. Runs only while the probe runs.
import * as http from 'http';

export interface Prompt { id: number; text: string; choices: string[]; }
export interface ProbeEvent { seq: number; kind: 'status' | 'info' | 'result' | 'done'; text: string; data?: any; }

export class ProbeServer {
  readonly token = Math.random().toString(36).slice(2, 10);
  private events: ProbeEvent[] = [];
  private prompt: Prompt | null = null;
  private waiters: Array<() => void> = [];
  private answerResolvers = new Map<number, (a: { choice: string; note?: string }) => void>();
  private nextPromptId = 1;
  private server: http.Server | null = null;

  start(port: number): Promise<void> {
    this.server = http.createServer((req, res) => this.handle(req, res));
    return new Promise((resolve, reject) => {
      this.server!.once('error', reject);
      this.server!.listen(port, '0.0.0.0', () => resolve());
    });
  }

  stop() { this.server?.close(); this.wake(); }

  emit(kind: ProbeEvent['kind'], text: string, data?: any) {
    this.events.push({ seq: this.events.length + 1, kind, text, data });
    this.wake();
  }

  /** Show a prompt and wait for the terminal user to pick one of the choices. */
  ask(text: string, choices: string[]): Promise<{ choice: string; note?: string }> {
    const id = this.nextPromptId++;
    this.prompt = { id, text, choices };
    this.wake();
    return new Promise(resolve => {
      this.answerResolvers.set(id, a => { this.prompt = null; resolve(a); });
    });
  }

  abortPrompt() { // e.g. hub disconnected
    this.prompt = null;
    for (const [, r] of this.answerResolvers) r({ choice: '(aborted)' });
    this.answerResolvers.clear();
  }

  private wake() { const w = this.waiters; this.waiters = []; w.forEach(f => f()); }

  private handle(req: http.IncomingMessage, res: http.ServerResponse) {
    const url = new URL(req.url || '/', 'http://x');
    if (url.searchParams.get('t') !== this.token) { res.writeHead(403).end(); return; }
    const send = (obj: any) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };

    if (req.method === 'GET' && url.pathname === '/state') {
      const since = Number(url.searchParams.get('since') || 0);
      const snapshot = () => ({ events: this.events.filter(e => e.seq > since), prompt: this.prompt });
      const ready = () => this.events.length > since || (this.prompt && url.searchParams.get('seenPrompt') !== String(this.prompt.id));
      if (ready()) { send(snapshot()); return; }
      const timer = setTimeout(() => { this.waiters = this.waiters.filter(w => w !== cb); send(snapshot()); }, 20000);
      const cb = () => { clearTimeout(timer); send(snapshot()); };
      this.waiters.push(cb);
      return;
    }
    if (req.method === 'POST' && url.pathname === '/answer') {
      let body = '';
      req.on('data', d => { body += d; });
      req.on('end', () => {
        try {
          const { id, choice, note } = JSON.parse(body);
          const r = this.answerResolvers.get(id);
          if (!r) { res.writeHead(409).end(); return; }
          this.answerResolvers.delete(id);
          r({ choice, note });
          send({ ok: true });
        } catch { res.writeHead(400).end(); }
      });
      return;
    }
    res.writeHead(404).end();
  }
}
