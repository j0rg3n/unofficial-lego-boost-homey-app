import { parse } from '../lib/MessageParser';
import { BoostController } from '../lib/BoostController';
import { PortStateManager } from '../lib/PortStateManager';
import { get } from '../lib/IoTypeMap';
import { MockLWPClient } from './mocks/MockLWPClient';
import * as C from '../lib/constants';
import * as F from './fixtures/moveHubCapture';

describe('real Move Hub capture', () => {
  describe('MessageParser', () => {
    test.each([
      ['portA_motor', C.PORT_A, C.IO_INT_MOTOR_TACHO],
      ['portB_motor', C.PORT_B, C.IO_INT_MOTOR_TACHO],
      ['portC_vision', C.PORT_C, C.IO_VISION],
      ['portD_motor', C.PORT_D, C.IO_EXT_MOTOR_TACHO],
      ['led', C.PORT_LED, C.IO_RGB_LIGHT],
      ['tilt', C.PORT_TILT, C.IO_INT_TILT],
      ['current', C.PORT_CURRENT, C.IO_CURRENT],
      ['voltage', C.PORT_VOLTAGE, C.IO_VOLTAGE],
    ])('parses attach for %s', (name, portId, ioTypeId) => {
      const msg: any = parse(F.ATTACHED[name]);
      expect(msg.messageType).toBe(C.MSG_HUB_ATTACHED_IO);
      expect(msg.event).toBe(C.ATTACHED_EVENT_ATTACHED);
      expect(msg.portId).toBe(portId);
      expect(msg.ioTypeId).toBe(ioTypeId);
    });

    test('parses the short virtual A+B attach message', () => {
      const msg: any = parse(F.ATTACHED.virtualAB);
      expect(msg.portId).toBe(C.PORT_VIRTUAL_AB);
      expect(msg.event).toBe(C.ATTACHED_EVENT_ATTACHED_VIRTUAL);
      expect(msg.ioTypeId).toBe(C.IO_INT_MOTOR_TACHO);
      expect(msg.virtualPortA).toBe(C.PORT_A);
      expect(msg.virtualPortB).toBe(C.PORT_B);
    });

    test('parses battery as a one-byte percentage', () => {
      const msg: any = parse(F.BATTERY_100);
      expect(msg.property).toBe(C.PROP_BATTERY_VOLT);
      expect(msg.value).toBe(100);
    });

    test('parses button press value', () => {
      expect((parse(F.BUTTON_PRESSED) as any).value).toBe(1);
      expect((parse(F.BUTTON_RELEASED) as any).value).toBe(0);
    });
  });

  describe('IoTypeMap', () => {
    test('voltage and current sensors expose no capabilities', () => {
      expect(get(C.IO_VOLTAGE, 'port_voltage')?.capabilities).toEqual([]);
      expect(get(C.IO_CURRENT, 'port_current')?.capabilities).toEqual([]);
    });

    test('virtual A+B port is command-only and adds no capabilities', () => {
      expect(get(C.IO_INT_MOTOR_TACHO, 'port_ab')?.capabilities).toEqual([]);
    });
  });

  describe('PortStateManager', () => {
    test('tracks every port of the hub', () => {
      const manager = new PortStateManager();
      for (const id of [0x00, 0x01, 0x02, 0x03, 0x10, 0x32, 0x3a, 0x3b, 0x3c]) {
        expect(manager.getPortKey(id)).not.toBeNull();
      }
      expect(manager.attach(C.PORT_LED, C.IO_RGB_LIGHT)?.portKey).toBe('port_led');
      expect(manager.attach(C.PORT_TILT, C.IO_INT_TILT)?.portKey).toBe('port_tilt');
    });
  });

  describe('BoostController with the full attach sequence', () => {
    test('emits port_attached for every hub port, including the virtual one', async () => {
      const mock = new MockLWPClient();
      const controller = new BoostController(mock);
      const attached: string[] = [];
      controller.on('port_attached', ({ portKey }) => attached.push(portKey));
      await controller.start();

      for (const msg of Object.values(F.ATTACHED)) mock.simulateNotification(msg);

      expect(attached.sort()).toEqual(
        ['port_a', 'port_ab', 'port_b', 'port_c', 'port_current', 'port_d', 'port_led', 'port_tilt', 'port_voltage'],
      );
    });

    test('emits the battery percentage unchanged', async () => {
      const mock = new MockLWPClient();
      const controller = new BoostController(mock);
      const seen: any[] = [];
      controller.on('hub_property', d => seen.push(d));
      await controller.start();

      mock.simulateNotification(F.BATTERY_100);

      expect(seen).toContainEqual(expect.objectContaining({ property: C.PROP_BATTERY_VOLT, value: 100 }));
    });

    test('does not emit port values for sensors without capabilities', async () => {
      const mock = new MockLWPClient();
      const controller = new BoostController(mock);
      const values: any[] = [];
      controller.on('port_value', d => values.push(d));
      await controller.start();
      mock.simulateNotification(F.ATTACHED.voltage);

      mock.simulateNotification(Buffer.from([0x06, 0x00, 0x45, C.PORT_VOLTAGE, 0x34, 0x0c]));

      expect(values).toEqual([]);
    });
  });
});
