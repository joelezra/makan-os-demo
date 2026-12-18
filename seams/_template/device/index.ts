import { z } from 'zod';
import { defineAdapters, realAdapter, unavailable } from '@makan/contracts';
import { template } from '../port/index.ts';
// By platform (seams/package.json imports): native.ts in the station app, native.web.ts in Node, vitest and the browser.
import { nativeLine } from '#_template/native';
import { templateOn } from './line.ts';

/**
 * This seam's device adapters, by the name a station's binding picks
 * (`adapters['template']`); packages/station composes this part (its
 * generated src/seams.gen.ts). Each one is a `realAdapter`: it reads its own
 * settings, and builds `unavailable(...)` where its hardware is not.
 */
export const device = defineAdapters(template, {
  line: realAdapter({
    env: z.object({ TEMPLATE_ADDRESS: z.string().min(1) }),
    build: (env) => {
      const line = nativeLine(env.TEMPLATE_ADDRESS);
      return line === undefined ? unavailable(`the ${template.name} runs line, which needs the station Android build`) : templateOn(line);
    },
  }),
});
