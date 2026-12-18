import { useFonts } from 'expo-font';
import { IBMPlexMono_500Medium, IBMPlexMono_600SemiBold, IBMPlexMono_700Bold } from '@expo-google-fonts/ibm-plex-mono';
import { IBMPlexSans_400Regular, IBMPlexSans_500Medium, IBMPlexSans_600SemiBold, IBMPlexSans_700Bold } from '@expo-google-fonts/ibm-plex-sans';
import Anton_400Regular from './fonts/Anton_400Regular.ttf';
import Poppins_400Regular from './fonts/Poppins_400Regular.ttf';
import Poppins_500Medium from './fonts/Poppins_500Medium.ttf';
import Poppins_600SemiBold from './fonts/Poppins_600SemiBold.ttf';
import Poppins_700Bold from './fonts/Poppins_700Bold.ttf';
import Poppins_800ExtraBold from './fonts/Poppins_800ExtraBold.ttf';

/** Load the kiosk's faces (tokens.ts `face`, `kdsFace`); true once they are ready, or once loading failed (the system face then stands in). Poppins and Anton are Google Fonts (SIL Open Font License), kept in kit/fonts. */
export function useKioskFonts(): boolean {
  const [loaded, failed] = useFonts({ Poppins_400Regular, Poppins_500Medium, Poppins_600SemiBold, Poppins_700Bold, Poppins_800ExtraBold, Anton_400Regular, IBMPlexSans_400Regular, IBMPlexSans_500Medium, IBMPlexSans_600SemiBold, IBMPlexSans_700Bold, IBMPlexMono_500Medium, IBMPlexMono_600SemiBold, IBMPlexMono_700Bold });
  return loaded || failed !== null;
}
