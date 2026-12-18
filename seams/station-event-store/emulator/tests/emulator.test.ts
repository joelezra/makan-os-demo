import type { Instant } from '@makan/contracts';
import { cloudCopyCases, effectMarkCases, retentionCases, storeContract, type MakeStore, type StoreUnderTest } from '../../port/tests/contract.ts';
import { stationEventStoreEmulator, type StationEventStoreEmulatorState } from '../index.ts';

/** The emulator under the port's shared cases: a restart is a new emulator restored from its saved state, as JSON. */
function emulatorUnderTest(clock: (() => Instant) | undefined, saved?: StationEventStoreEmulatorState): StoreUnderTest {
  const store = stationEventStoreEmulator({ ...(clock !== undefined && { clock }), ...(saved !== undefined && { restored: saved }) });
  return {
    store,
    reopen: () => Promise.resolve(emulatorUnderTest(clock, JSON.parse(JSON.stringify(store.state())) as StationEventStoreEmulatorState)),
    arm: (scenario) => {
      store.arm(scenario);
    },
    // A state saved before owners were kept: events of the station's stream, and no owner.
    unowned: (events) => Promise.resolve(emulatorUnderTest(clock, { scenario: 'healthy', owner: null, ownStreams: [], streams: { [String(events[0]?.streamId)]: events }, cursors: {}, projections: {}, view: null, cloud: { inUse: null, building: null }, binding: null })),
  };
}

const emulator: MakeStore = (options = {}) => Promise.resolve(emulatorUnderTest(options.clock));

storeContract('emulator', emulator);
cloudCopyCases('emulator', emulator);
retentionCases('emulator', emulator);
effectMarkCases('emulator', emulator);
