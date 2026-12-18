import { registerRootComponent } from 'expo';
import { Entry } from '#entry';
import { StationRoot } from './kit/index.ts';

registerRootComponent(() => (
  <StationRoot>
    <Entry />
  </StationRoot>
));
