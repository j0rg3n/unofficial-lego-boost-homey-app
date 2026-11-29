// Raw LWP notifications captured from a real Move Hub (see HARDWARE-FINDINGS.md).
// Identifiers (address, name, MAC property) are not included.
const b = (hex: string) => Buffer.from(hex.replace(/\s+/g, ''), 'hex');

// Hub Attached I/O, sent by the hub right after notifications are enabled.
export const ATTACHED = {
  portA_motor:  b('0f 00 04 00 01 27 00 00 00 00 10 00 00 00 10'),
  portB_motor:  b('0f 00 04 01 01 27 00 00 00 00 10 00 00 00 10'),
  portC_vision: b('0f 00 04 02 01 25 00 00 00 00 10 00 00 00 10'),
  portD_motor:  b('0f 00 04 03 01 26 00 00 00 00 10 00 00 00 10'),
  virtualAB:    b('09 00 04 10 02 27 00 00 01'),
  led:          b('0f 00 04 32 01 17 00 00 00 00 01 06 00 00 20'),
  tilt:         b('0f 00 04 3a 01 28 00 00 00 00 10 00 00 01 02'),
  current:      b('0f 00 04 3b 01 15 00 02 00 00 00 00 00 01 00'),
  voltage:      b('0f 00 04 3c 01 14 00 02 00 00 00 00 00 01 00'),
};

// Hub property updates (operation 0x06).
export const BATTERY_100 = b('06 00 01 06 06 64');
export const BUTTON_PRESSED = b('06 00 01 02 06 01');
export const BUTTON_RELEASED = b('06 00 01 02 06 00');

// Port values (0x45).
export const TILT_ACCEL_FLAT = b('07 00 45 3a 02 fd 42');
export const VISION_COLOR_RED = b('05 00 45 02 09');
