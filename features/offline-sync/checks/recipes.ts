import { recipe } from '@makan/cli/kit';
import { cliName } from '@makan/contracts';
import { menuAtKioskStep, riceLaterStep, sampleItemFiles, sampleMenuSteps } from '../../menu-catalogue/checks/index.ts';
import { DraftStarted, StartDraft, feature as bill } from '../../bill-and-receipt/domain/index.ts';

export const kioskSellsOffline = recipe('a kiosk with no internet keeps selling on what it holds, and catches up when it is back', {
  journey: 'offline-sync.kiosk-sells-offline',
  intent: "Station u1 holds the menu (white rice at RM1.50). With its cloud link offline (`seam cloud-link arm offline`), the cloud raises the rice to RM1.60: the kiosk still shows RM1.50 and still starts an order. With the link back, its next sync brings RM1.60.",
  files: sampleItemFiles,
  steps: [
    ...sampleMenuSteps,
    menuAtKioskStep({ name: 'White rice', price: { unitPrice: 150 } }),
    { line: 'seam cloud-link arm offline' },
    riceLaterStep,
    menuAtKioskStep({ name: 'White rice', price: { unitPrice: 150 } }),
    { line: `${bill.name} ${cliName(StartDraft.kind)} --station u1`, expect: 'accepted', events: [DraftStarted.kind] },
    { line: 'seam cloud-link arm answers' },
    menuAtKioskStep({ name: 'White rice', price: { unitPrice: 160 } }),
  ],
});
