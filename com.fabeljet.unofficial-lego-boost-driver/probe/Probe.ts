/* eslint-disable @typescript-eslint/no-explicit-any */
// Dev-only interactive hardware probe. Connects to a real Boost hub through the Homey BLE API,
// walks the user through checks via tools/probe-console.ts (prompts over ProbeServer), and logs every byte
// with a [PROBE] prefix. Raw output may contain device identifiers: keep it in the git-ignored probe-output/.
import * as os from 'os';
import * as C from '../lib/constants';
import { PROBE_SCAN_TIMEOUT_MS, PROBE_HTTP_PORT } from './config';
import { ProbeServer } from './ProbeServer';

const norm = (u: string) => String(u).replace(/-/g, '').toLowerCase();
const hex = (b: ArrayLike<number>) => Array.from(b as any, (x: number) => x.toString(16).padStart(2, '0')).join(' ');
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
const frame = (type: number, ...payload: number[]) => Buffer.from([3 + payload.length, 0x00, type, ...payload]);
const le32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];

const PORT_LED = 0x32, PORT_TILT = 0x3a, PORT_CURRENT = 0x3b, PORT_VOLTAGE = 0x3c;
const COLOR_NAMES = ['Off/black', 'Pink', 'Purple', 'Blue', 'Light blue', 'Cyan', 'Green', 'Yellow', 'Orange', 'Red', 'White', 'Other'];

interface PortInfo { ioType: number; modeCount?: number; inputMask?: number; outputMask?: number }
interface ValueSample { port: number; mode: number; bytes: string; t: number }

export class Probe {
  private ports = new Map<number, PortInfo>();
  private char: any = null;
  private peripheral: any = null;
  private connected = false;
  private modeOf = new Map<number, number>();
  private samples: ValueSample[] = [];
  private lastProp = new Map<number, string>();
  private keepAlive: any = null;
  private server = new ProbeServer();

  constructor(private homey: any, private logFn: (...a: any[]) => void) {}

  private log(msg: string) { this.logFn(`[PROBE] ${msg}`); }
  private status(text: string) { this.log(text); this.server.emit('status', text); }
  private info(text: string) { this.log(text); this.server.emit('info', text); }

  // ---- orchestration ------------------------------------------------------
  async run() {
    try {
      await this.server.start(PROBE_HTTP_PORT);
      let addr = '';
      try { addr = await this.homey.cloud.getLocalAddress(); } catch { /* ignore */ }
      const ifaces = Object.values(os.networkInterfaces()).flat().filter((i: any) => i && i.family === 'IPv4' && !i.internal).map((i: any) => i.address);
      // The console parses this line from the `homey app run` output.
      this.log(`PROBE-CONSOLE ${JSON.stringify({ localAddress: addr, ifaces, port: PROBE_HTTP_PORT, token: this.server.token })}`);
      this.status('Probe started. Press the hub button to power it on.');

      const deadline = Date.now() + PROBE_SCAN_TIMEOUT_MS;
      while (!this.connected && Date.now() < deadline) {
        const adv = await this.findHub(deadline);
        if (!adv) break;
        try { await this.connect(adv); } catch (err: any) {
          this.status(`Connect failed (${err?.message || err}). Press the hub button again.`);
          await sleep(1000);
        }
      }
      if (!this.connected) { this.status('Hub not connected before timeout.'); return; }
      this.startKeepAlive();
      await this.runSteps();
      this.server.emit('done', 'All steps finished.');
    } catch (err: any) {
      this.log(`ERROR ${err?.stack || err}`);
      this.server.emit('done', `Aborted: ${err?.message || err}`);
    } finally {
      await sleep(1500); // let the console fetch the final events
      await this.cleanup();
    }
  }

  private async findHub(deadline: number): Promise<any> {
    while (Date.now() < deadline) {
      try {
        // discover() rejects 128-bit UUID filters (4 or 8 hex chars only): scan unfiltered, match here.
        const all: any[] = (await this.homey.ble.discover()) || [];
        const hit = all.find(a => (a.serviceUuids || []).map(norm).includes(norm(C.SERVICE_UUID)));
        this.log(`scan: ${all.length} advertisement(s), hub ${hit ? 'seen' : 'not seen'}`);
        if (hit) {
          this.log(`found hub: localName=${hit.localName} uuid=${hit.uuid} address=${hit.address} rssi=${hit.rssi}`);
          this.status(`Hub found (signal ${hit.rssi} dBm). Connecting...`);
          return hit;
        }
      } catch (err: any) { this.log(`scan error: ${err?.message || err}`); }
      await sleep(2000);
    }
    return null;
  }

  private async connect(adv: any) {
    for (let attempt = 1; attempt <= 3 && !this.peripheral; attempt++) {
      const t0 = Date.now();
      try {
        this.peripheral = attempt === 2 ? await (await this.homey.ble.find(adv.uuid)).connect() : await adv.connect();
        this.log(`connect attempt ${attempt} ok after ${Date.now() - t0} ms`);
      } catch (err: any) {
        this.log(`connect attempt ${attempt} failed after ${Date.now() - t0} ms: ${err?.message || err}`);
        if (attempt === 3) throw err;
      }
    }
    const services: any[] = await this.peripheral.discoverServices([]);
    const service = services.find(s => norm(s.uuid) === norm(C.SERVICE_UUID));
    if (!service) throw new Error('LWP service not found');
    const chars: any[] = await service.discoverCharacteristics([C.CHARACTERISTIC_UUID]);
    this.char = chars.find(c => norm(c.uuid) === norm(C.CHARACTERISTIC_UUID));
    if (!this.char) throw new Error('LWP characteristic not found');
    await this.char.subscribeToNotifications((data: Buffer) => this.onRx(data));
    this.connected = true;
    try { this.peripheral.once('disconnect', () => { this.connected = false; this.status('HUB DISCONNECTED (it powers off after ~30 s idle).'); this.server.abortPrompt(); }); } catch { /* ignore */ }
    this.status('Connected.');
  }

  private startKeepAlive() {
    // The hub powers off after ~30 s of inactivity; a cheap request every 2 s keeps it awake while we wait for the user (an 8 s interval was too slow: the hub dropped the link within 6-9 s of idle at a prompt).
    this.keepAlive = setInterval(() => {
      if (this.connected) this.write(frame(C.MSG_HUB_PROPERTIES, C.PROP_BATTERY_VOLT, C.OP_REQUEST_UPDATE)).catch(() => {});
    }, 2000);
  }

  private async cleanup() {
    clearInterval(this.keepAlive);
    try { if (this.peripheral && this.connected) await this.peripheral.disconnect(); } catch (err: any) { this.log(`disconnect error: ${err?.message || err}`); }
    this.server.stop();
  }

  // ---- transport ----------------------------------------------------------
  // Homey BLE rejects overlapping writes with 'In Progress'; every write goes through this chain.
  private writeChain: Promise<unknown> = Promise.resolve();
  private write(buf: Buffer): Promise<void> {
    const p = this.writeChain.then(() => this.char.write(buf));
    this.writeChain = p.catch(() => {});
    return p;
  }

  private async tx(label: string, buf: Buffer, waitMs = 500) {
    if (!this.connected) throw new Error('hub disconnected');
    this.log(`TX ${label}: ${hex(buf)}`);
    await this.write(buf);
    await sleep(waitMs);
  }

  private onRx(data: Buffer) {
    const type = data.length > 2 ? data[2] : -1;
    let note = '';
    try { note = this.decode(data); } catch (e: any) { note = `decode error ${e.message}`; }
    this.log(`RX type=0x${type.toString(16)} len=${data.length}: ${hex(data)}${note ? '  | ' + note : ''}`);
  }

  private decode(d: Buffer): string {
    const type = d[2];
    if (type === C.MSG_HUB_ATTACHED_IO) {
      const port = d[3], ev = d[4];
      if (ev === 0x00) { this.ports.delete(port); return `port 0x${port.toString(16)} DETACHED`; }
      const ioType = d[5] | (d[6] << 8);
      const existing = this.ports.get(port);
      if (existing) existing.ioType = ioType; else this.ports.set(port, { ioType });
      return `port 0x${port.toString(16)} event=${ev} ioType=0x${ioType.toString(16)}`;
    }
    if (type === C.MSG_HUB_PROPERTIES) { this.lastProp.set(d[3], hex(d.slice(5))); return `property 0x${d[3].toString(16)} op=${d[4]} value=${hex(d.slice(5))}`; }
    if (type === 0x43 && d[4] === 0x01) {
      const port = d[3];
      const info = this.ports.get(port) || { ioType: -1 };
      info.modeCount = d[6]; info.inputMask = d[7] | (d[8] << 8); info.outputMask = d[9] | (d[10] << 8);
      this.ports.set(port, info);
      return `port 0x${port.toString(16)} modes=${info.modeCount}`;
    }
    if (type === C.MSG_PORT_VALUE) {
      const port = d[3];
      this.samples.push({ port, mode: this.modeOf.get(port) ?? -1, bytes: hex(d.slice(4)), t: Date.now() });
      return `port 0x${port.toString(16)} value=${hex(d.slice(4))}`;
    }
    if (type === C.MSG_PORT_FEEDBACK) return `feedback port 0x${d[3].toString(16)} flags=0x${d[4].toString(16)}`;
    if (type === C.MSG_GENERIC_ERROR) return `ERROR-REPLY cmd=0x${d[3].toString(16)} code=0x${d[4].toString(16)}`;
    return '';
  }

  // ---- helpers for steps --------------------------------------------------
  /** Enable an input mode, collect value notifications for `ms`, disable it again. */
  private async listen(port: number, mode: number, ms: number): Promise<string[]> {
    this.modeOf.set(port, mode);
    const start = this.samples.length;
    await this.tx(`port 0x${port.toString(16)} mode ${mode} ON`, frame(C.MSG_PORT_INPUT_FMT, port, mode, ...le32(1), 0x01), ms);
    await this.tx(`port 0x${port.toString(16)} mode ${mode} OFF`, frame(C.MSG_PORT_INPUT_FMT, port, mode, ...le32(1), 0x00), 150);
    return this.samples.slice(start).filter(s => s.port === port && s.mode === mode).map(s => s.bytes);
  }

  private async ask(step: string, text: string, choices: string[], extra?: any) {
    const a = await this.server.ask(text, [...choices, 'Skip']);
    if (a.choice === '(aborted)') throw new Error('hub disconnected during prompt');
    this.server.emit('result', `${step}: ${a.choice}${a.note ? ` (${a.note})` : ''}`, { step, question: text, ...a, ...extra });
    return a.choice;
  }

  private record(step: string, data: any) { this.server.emit('result', step, { step, ...data }); }

  private motors() { return [...this.ports].filter(([, i]) => [C.IO_MOTOR, C.IO_EXT_MOTOR_TACHO, C.IO_INT_MOTOR_TACHO].includes(i.ioType)).map(([p]) => p).sort((a, b) => a - b); }

  // ---- steps --------------------------------------------------------------
  private async runSteps() {
    await sleep(3000); // hub announces attached IO right after subscribe
    this.record('attached-ports', { ports: [...this.ports].map(([p, i]) => ({ port: p, ioType: i.ioType })) });
    this.info(`Attached: ${[...this.ports].map(([p, i]) => `0x${p.toString(16)}=0x${i.ioType.toString(16)}`).join(' ')}`);

    const run = await this.ask('run-type', 'Which checks do you want to run?', ['Full run', 'Rig only (motor + colour sensor pinwheel)']);
    if (run.startsWith('Rig')) { await this.stepRig(); return; }

    await this.stepHubInfo();
    await this.stepButton();
    await this.stepAlerts();
    await this.stepTilt();
    await this.stepLed();
    await this.stepMotors();
    await this.stepVision();
    await this.stepRig();
  }

  private async stepHubInfo() {
    for (let prop = 0x01; prop <= 0x0d; prop++) {
      if (prop === 0x0d) continue; // MAC address: identifier, never recorded
      await this.tx(`hub property 0x${prop.toString(16)}`, frame(C.MSG_HUB_PROPERTIES, prop, C.OP_REQUEST_UPDATE), 200);
    }
    for (const [p, i] of this.ports) {
      await this.tx(`port 0x${p.toString(16)} info`, frame(C.MSG_PORT_INFO_REQ, p, 0x01), 250);
      void i;
    }
    this.record('hub-properties', { props: [...this.lastProp].filter(([k]) => k !== 0x01 && k !== 0x0d).map(([k, v]) => ({ prop: k, value: v })) });
    const v = await this.listen(PORT_VOLTAGE, 0, 1000);
    const c = await this.listen(PORT_CURRENT, 1, 1000);
    this.record('battery-voltage-current', { voltageRaw: v.slice(-1), currentRaw: c.slice(-1) });
    const level = await this.ask('battery-level', 'Hub battery level reported (property 0x06) — what do you expect? (new cells = high)', ['Fresh cells', 'Half used', 'Nearly empty']);
    void level;
  }

  private async stepButton() {
    await this.tx('button updates ON', frame(C.MSG_HUB_PROPERTIES, C.PROP_BUTTON, C.OP_ENABLE_UPDATES), 200);
    this.status('>>> PRESS the hub button once and release it (waiting up to 20 s).');
    const before = this.lastProp.get(0x02);
    const seen: string[] = [];
    const t0 = Date.now();
    const origLog = this.lastProp.get(0x02);
    void origLog;
    while (Date.now() - t0 < 20000 && seen.length < 2) {
      await sleep(250);
      const now = this.lastProp.get(0x02);
      if (now !== undefined && now !== (seen[seen.length - 1] ?? before)) seen.push(now);
    }
    this.record('button', { before, transitions: seen });
    await this.ask('button-confirm', `Button notifications seen: ${seen.join(' -> ') || 'none'}. Did you press it?`, ['Yes, pressed once', 'Yes, held it', 'No']);
    await this.tx('button updates OFF', frame(C.MSG_HUB_PROPERTIES, C.PROP_BUTTON, C.OP_DISABLE_UPDATES), 200);
  }

  private async stepAlerts() {
    for (let alert = 1; alert <= 4; alert++) {
      await this.tx(`alert ${alert} request (op 3)`, frame(C.MSG_HUB_ALERTS, alert, 0x03), 300);
    }
    for (let alert = 1; alert <= 4; alert++) {
      await this.tx(`alert ${alert} enable (op 1)`, frame(C.MSG_HUB_ALERTS, alert, 0x01), 300);
    }
    this.info('Alerts exercised; see replies in the run log.');
  }

  private async stepTilt() {
    const positions = [
      'Lay the hub FLAT on the table, label up',
      'Tilt the hub NOSE UP (front raised), hold still',
      'Tilt the hub NOSE DOWN, hold still',
      'Roll the hub onto its LEFT side, hold still',
      'Roll the hub onto its RIGHT side, hold still',
      'Turn the hub UPSIDE DOWN, hold still',
    ];
    for (const pos of positions) {
      const go = await this.ask('tilt', `${pos}. Ready?`, ['Ready']);
      if (go === 'Skip') continue;
      const out: Record<string, string[]> = {};
      for (const [mode, name] of [[0, 'ANGLE'], [1, 'TILT'], [2, 'ORIENT'], [4, 'ACCEL']] as const) {
        out[name] = (await this.listen(PORT_TILT, mode, 1000)).slice(-2);
      }
      this.record('tilt-position', { position: pos, readings: out });
      this.info(`${pos}: ${JSON.stringify(out)}`);
    }
  }

  private async stepLed() {
    await this.tx('LED mode 0 (colour index)', frame(C.MSG_PORT_INPUT_FMT, PORT_LED, 0x00, ...le32(1), 0x00), 200);
    for (const idx of [0, 3, 5, 6, 7, 8, 9, 10]) {
      await this.tx(`LED colour index ${idx}`, frame(C.MSG_PORT_OUTPUT, PORT_LED, C.EXEC_IMMEDIATE_FEEDBACK, C.SUB_WRITE_LED_RGB, 0x00, idx), 300);
      await this.ask('led-index', `LED set to colour index ${idx}. What colour do you see?`, COLOR_NAMES, { index: idx });
    }
    await this.tx('LED mode 1 (RGB)', frame(C.MSG_PORT_INPUT_FMT, PORT_LED, 0x01, ...le32(1), 0x00), 200);
    for (const [r, g, b] of [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 255], [255, 128, 0]]) {
      await this.tx(`LED rgb ${r},${g},${b}`, frame(C.MSG_PORT_OUTPUT, PORT_LED, C.EXEC_IMMEDIATE_FEEDBACK, C.SUB_WRITE_LED_RGB, 0x01, r, g, b), 300);
      await this.ask('led-rgb', `LED set to RGB ${r},${g},${b}. What colour do you see?`, COLOR_NAMES, { rgb: [r, g, b] });
    }
    await this.tx('LED off', frame(C.MSG_PORT_OUTPUT, PORT_LED, C.EXEC_IMMEDIATE_FEEDBACK, C.SUB_WRITE_LED_RGB, 0x01, 0, 0, 0), 200);
  }

  private async stepMotors() {
    for (const port of this.motors()) {
      const label = `0x${port.toString(16)}`;
      const go = await this.ask('motor', `Motor on port ${label} will run ~1 s forward (speed +30), then backward (-30). Keep it clear of obstacles.`, ['Run it']);
      if (go === 'Skip') continue;
      const posBefore = (await this.listen(port, 2, 500)).slice(-1);
      await this.tx(`motor ${label} +30`, frame(C.MSG_PORT_OUTPUT, port, C.EXEC_IMMEDIATE_FEEDBACK, C.SUB_START_SPEED, 30, 50, 0x03), 1000);
      await this.tx(`motor ${label} stop`, frame(C.MSG_PORT_OUTPUT, port, C.EXEC_IMMEDIATE_FEEDBACK, C.SUB_START_SPEED, 0, 0, 0x03), 300);
      const posFwd = (await this.listen(port, 2, 500)).slice(-1);
      const fwd = await this.ask('motor-forward', `Port ${label}, speed +30: what did you see?`, ['Turned clockwise (looking at the shaft)', 'Turned counter-clockwise', 'Did not move', 'A different motor moved'], { port, posBefore, posAfter: posFwd });
      await this.tx(`motor ${label} -30`, frame(C.MSG_PORT_OUTPUT, port, C.EXEC_IMMEDIATE_FEEDBACK, C.SUB_START_SPEED, 0xe2, 50, 0x03), 1000);
      await this.tx(`motor ${label} stop`, frame(C.MSG_PORT_OUTPUT, port, C.EXEC_IMMEDIATE_FEEDBACK, C.SUB_START_SPEED, 0, 0, 0x03), 300);
      const posBack = (await this.listen(port, 2, 500)).slice(-1);
      await this.ask('motor-backward', `Port ${label}, speed -30: what did you see?`, ['Opposite direction to forward', 'Same direction as forward', 'Did not move'], { port, posAfter: posBack });
      void fwd;
    }
  }

  private async stepVision() {
    const vision = [...this.ports].find(([, i]) => i.ioType === C.IO_VISION);
    if (!vision) { this.info('No vision sensor attached; skipping.'); return; }
    const port = vision[0];
    for (const target of ['Red', 'Blue', 'Green', 'Yellow', 'White', 'Nothing in front of the sensor']) {
      const go = await this.ask('vision-color', `Hold a ${target.toLowerCase()} object about 2 cm from the sensor on port 0x${port.toString(16)}. Ready?`, ['Ready']);
      if (go === 'Skip') continue;
      const color = await this.listen(port, 0, 800);
      const prox = await this.listen(port, 1, 800);
      this.record('vision-reading', { target, colorIdx: color.slice(-2), proximity: prox.slice(-2) });
      this.info(`${target}: colour=${color.slice(-1)} prox=${prox.slice(-1)}`);
    }
  }
  // ---- rig: motor driving a colour pinwheel in front of the vision sensor ---------------------
  private async setMode(port: number, mode: number, delta: number, on: boolean) {
    this.modeOf.set(port, mode);
    await this.tx(`port 0x${port.toString(16)} mode ${mode} ${on ? 'ON' : 'OFF'} delta ${delta}`, frame(C.MSG_PORT_INPUT_FMT, port, mode, ...le32(delta), on ? 0x01 : 0x00), 150);
  }

  /** Collapse samples into [msSinceStart, bytes] entries, dropping consecutive duplicates. */
  private timeline(from: number, port: number, t0: number): Array<[number, string]> {
    const out: Array<[number, string]> = [];
    for (const s of this.samples.slice(from).filter(x => x.port === port)) {
      if (!out.length || out[out.length - 1][1] !== s.bytes) out.push([s.t - t0, s.bytes]);
    }
    return out;
  }

  private colorName(bytes: string | undefined) { const i = bytes ? parseInt(bytes.split(' ')[0], 16) : NaN; return Number.isNaN(i) ? '?' : `${i}:${COLOR_NAMES[i] ?? '?'}`; }

  private async stepRig() {
    const vision = [...this.ports].find(([, i]) => i.ioType === C.IO_VISION)?.[0];
    const candidates = this.motors().filter(p => p !== 0x10);
    let motor: number | undefined = candidates[candidates.length - 1];
    if (candidates.length > 1) {
      const labels = candidates.map(p => `Port 0x${p.toString(16)}`);
      const pick = await this.ask('rig-motor', 'Which motor turns the pinwheel?', labels);
      motor = candidates[labels.indexOf(pick)];
    }
    this.record('rig-ports', { vision, motor });
    if (vision === undefined || motor === undefined) { this.info('Rig needs a vision sensor and an external motor; skipping.'); return; }
    const M = `0x${motor.toString(16)}`;
    const go = await this.ask('rig-start', `Rig test: motor ${M} turns the colour pinwheel in front of the sensor on 0x${vision.toString(16)}. The motor will spin slowly and move in fixed angles. Pinwheel mounted and clear?`, ['Ready']);
    if (go === 'Skip') return;

    const out = (cmd: string, buf: Buffer, ms = 300) => this.tx(cmd, buf, ms);
    const spin = (speed: number) => frame(C.MSG_PORT_OUTPUT, motor, C.EXEC_IMMEDIATE_FEEDBACK, C.SUB_START_SPEED, speed & 255, 100, 0x03);
    const stop = () => out('stop', spin(0), 300);
    const forDegrees = (deg: number, speed: number) => frame(C.MSG_PORT_OUTPUT, motor, C.EXEC_IMMEDIATE_FEEDBACK, 0x0b, ...le32(deg), speed & 255, 100, 126, 0x03);
    const gotoAbs = (pos: number) => frame(C.MSG_PORT_OUTPUT, motor, C.EXEC_IMMEDIATE_FEEDBACK, 0x0d, ...le32(pos), 30, 100, 126, 0x03);
    const preset = (pos: number) => frame(C.MSG_PORT_OUTPUT, motor, C.EXEC_IMMEDIATE_FEEDBACK, 0x51, 0x02, ...le32(pos));

    // 1. Colour stream while spinning, once per motor input mode: does the motor report while moving?
    for (const [mode, name] of [[2, 'POS'], [1, 'SPEED']] as const) {
      await this.setMode(vision, 0, 1, true);
      await this.setMode(motor, mode, 1, true);
      const from = this.samples.length, t0 = Date.now();
      await out(`spin +30 (${name})`, spin(30), 2500);
      await stop();
      await sleep(500);
      const colors = this.timeline(from, vision, t0), motorVals = this.timeline(from, motor, t0);
      await this.setMode(motor, mode, 1, false);
      await this.setMode(vision, 0, 1, false);
      this.record('rig-spin', { motorMode: name, colorTimeline: colors, motorTimeline: motorVals, motorSamples: motorVals.length });
      this.info(`spin, motor mode ${name}: colours ${colors.map(c => this.colorName(c[1])).join(' > ') || 'none'}; motor samples ${motorVals.length}`);
    }

    // 2/3. Moves. Position streams (mode 2 notifications ON) during the move; afterwards a one-off
    // 'port information request: value' (0x21, type 0) is compared with the last streamed value.
    const ZERO = { pos: 0 };
    const moveAndRead = async (kind: string, detail: any, cmd: string, buf: Buffer, waitMs: number) => {
      await this.setMode(motor, 2, 1, true);
      await this.setMode(vision, 0, 1, true);
      const from = this.samples.length, t0 = Date.now();
      await out(cmd, buf, waitMs);
      const tEnd = Date.now();
      const stream = this.timeline(from, motor, t0);
      // The sensor only reports changes: the last streamed value is the colour at rest.
      const restColors = this.colorName(this.samples.slice(from).filter(x => x.port === vision).slice(-1)[0]?.bytes);
      await this.setMode(vision, 0, 1, false);
      await this.setMode(motor, 2, 1, false);
      const before = this.samples.length;
      await out('value request (0x21 type 0)', frame(C.MSG_PORT_INFO_REQ, motor, 0x00), 500);
      const requested = this.samples.slice(before).filter(x => x.port === motor).map(x => x.bytes);
      this.record(kind, { ...detail, streamedLast: stream.slice(-1)[0]?.[1], streamedCount: stream.length, requested, colorAtRest: restColors });
      this.info(`${kind} ${JSON.stringify(detail)}: streamed ${stream.slice(-1)[0]?.[1]} (${stream.length} samples), requested ${requested.join('|') || 'none'}, colour ${restColors}`);
    };
    void ZERO;
    await out('preset position 0', preset(0));
    for (const deg of [90, 90, 180, 360, -90]) {
      await moveAndRead('rig-relative', { commanded: deg }, `turn ${deg} deg`, forDegrees(Math.abs(deg), deg < 0 ? -30 : 30), 2500);
    }
    await out('preset position 0', preset(0));
    for (const target of [0, 90, 180, 270, 360, 0]) {
      await moveAndRead('rig-absolute', { target }, `goto ${target}`, gotoAbs(target), 3000);
    }
    await stop();
    await this.ask('rig-observe', 'Did the pinwheel move in clean, repeatable steps (no slipping or hitting the sensor)?', ['Yes', 'It slipped / uneven', 'It did not move']);
  }
}
