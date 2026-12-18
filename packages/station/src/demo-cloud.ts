import type { StationContext } from '@makan/contracts';
import type { StationBinding } from './runtime/binding.ts';
import type { DemoCloudAnswer, DemoCloudRequest, FeatureStation } from './kit/index.ts';

const NO_ANSWER: DemoCloudAnswer = { outcome: 'failed', cause: 'the emulated cloud gives no answer' };

/**
 * The laptop's emulated cloud (`?cloud=emulated`): a command the kiosk runs
 * (a member lookup) is answered by the demo of the feature that owns it
 * (FeatureStation.demoCloud), at this station, its outlet and its open day.
 * Only a test outlet's kiosk gets a demo answer: a live kiosk, a kiosk before
 * its first day, or a command no feature's demo answers gets no answer, as
 * with no network.
 */
export function answerAsDemoCloud(binding: StationBinding, context: Pick<StationContext, 'businessDay'>, parts: readonly FeatureStation[], request: DemoCloudRequest): DemoCloudAnswer {
  if (binding.trading.mode !== 'test' || context.businessDay === null) return NO_ANSWER;
  const owner = parts.find((part) => part.feature === request.feature);
  return owner?.demoCloud?.(request, { groupId: binding.groupId, stationId: binding.stationId, outletId: binding.outletId, businessDay: context.businessDay }) ?? NO_ANSWER;
}

