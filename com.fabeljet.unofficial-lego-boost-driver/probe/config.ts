// Hardware probe switches. Keep PROBE_ENABLED = false in commits.
// tools/probe-console.ts flips it for the duration of a run and restores it afterwards.
export const PROBE_ENABLED = false;

// How long to wait for the user to power on the hub before giving up.
export const PROBE_SCAN_TIMEOUT_MS = 180000;

// Port of the dev-only HTTP channel between the probe (on the Homey) and tools/probe-console.ts.
export const PROBE_HTTP_PORT = 8765;
