import { z } from 'zod';
import { defineAdapters, realAdapter } from '@makan/contracts';
import { chooseByRules, personalise } from '../port/index.ts';

export const adapters = defineAdapters(
  personalise,
  {
    rules: realAdapter({
      env: z.object({}),
      build: () => ({ choose: (request) => Promise.resolve(chooseByRules(request)) }),
    }),
  },
  { outsideDev: 'rules' },
);
