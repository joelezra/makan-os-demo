import { bundleCloud, bundledStation } from './bundle-binding.ts';
import { CloudStation } from './cloud-station.tsx';
import { SetUpScreen } from './set-up-screen.tsx';

const bound = bundleCloud({
  EXPO_PUBLIC_STATION_CLOUD_ORIGIN: process.env.EXPO_PUBLIC_STATION_CLOUD_ORIGIN,
  EXPO_PUBLIC_STATION_GROUP: process.env.EXPO_PUBLIC_STATION_GROUP,
  EXPO_PUBLIC_STATION_OUTLET: process.env.EXPO_PUBLIC_STATION_OUTLET,
  EXPO_PUBLIC_STATION_ID: process.env.EXPO_PUBLIC_STATION_ID,
  EXPO_PUBLIC_STATION_LOGIN: process.env.EXPO_PUBLIC_STATION_LOGIN,
  EXPO_PUBLIC_STATION_CODE: process.env.EXPO_PUBLIC_STATION_CODE,
});
const binding = bound === null ? null : bundledStation(bound, { scale: process.env.EXPO_PUBLIC_STATION_SCALE, scanner: process.env.EXPO_PUBLIC_STATION_SCANNER, printer: process.env.EXPO_PUBLIC_STATION_PRINTER }, true);

/**
 * The installed app's entry (package.json `imports`, `#entry`, under Metro's
 * react-native condition in a normal build): the cloud station its bundle
 * names, else the set-up screen, which sells nothing. It never reaches the
 * demo shop, its sample data, LAN or cloud, the fault switches or the test
 * driver (R28): a demo build picks demo-entry.tsx instead (metro.config.cjs).
 */
export function Entry() {
  return binding === null ? <SetUpScreen /> : <CloudStation binding={binding} />;
}
