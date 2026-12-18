import { onClock, recipe } from '@makan/cli/kit';
import { addLinkStep, ainaSteps } from '../../crew/checks/index.ts';
import { demoShopSteps, orchardAtSteps, outletManagerStep } from '../../organisation/checks/index.ts';

const OPEN = '2026-12-14T09:00:00+08:00';
const shop = demoShopSteps(OPEN);

const DUTY = '01b40000-0000-7000-8000-00000000d001';
const SECOND_DUTY = '01b40000-0000-7000-8000-00000000d002';
const LATER_DUTY = '01b40000-0000-7000-8000-00000000d003';
const ATTENDANCE = '01b40000-0000-7000-8000-00000000a001';
const UNPLANNED = '01b40000-0000-7000-8000-00000000a002';
const ROUGH = '01b40000-0000-7000-8000-00000000a003';
const LEAVE = '01b40000-0000-7000-8000-00000000e001';
const SECOND_LEAVE = '01b40000-0000-7000-8000-00000000e002';
const BEN_DUTY = '01b40000-0000-7000-8000-00000000d004';
const OFFER = '01b40000-0000-7000-8000-00000000f001';
const SECOND_OFFER = '01b40000-0000-7000-8000-00000000f002';
const LAPSED_OFFER = '01b40000-0000-7000-8000-00000000f004';
const BEN_OFFER = '01b40000-0000-7000-8000-00000000f005';
const ORCHARD = '01b40000-0000-7000-8000-00000000b0b1';
const KM_MANAGER = '01b40000-0000-7000-8000-00000000b001';
const asKmManager = `--as staff:${KM_MANAGER}`;

const settingsStep = {
  line: 'roster set-roster-settings --grace-minutes 5 --leave-kinds annual,medical --most-leave-days 31 --from settings.json',
  expect: 'accepted' as const,
  events: ['roster settings set'],
};

const placeStep = { line: 'roster set-clock-in-place --outlet-id {outletId} --radius-metres 150 --from place.json', expect: 'accepted' as const, events: ['clock-in place set'] };

const files = {
  'settings.json': JSON.stringify({ roleLabels: [{ label: 'kitchen', department: 'Kitchen' }, { label: 'counter', department: null }], correctionReasons: ['forgot to clock out', 'phone problem', 'other'] }),
  'place.json': JSON.stringify({ point: { latitude: 3.142, longitude: 101.719 } }),
  'reading-here.json': JSON.stringify({ reading: { latitude: 3.1421, longitude: 101.7191, accuracyMetres: 20, readAt: '2026-12-15T10:12:00+08:00' } }),
  'unplanned-away.json': JSON.stringify({ dutyId: null, reading: { latitude: 3.16, longitude: 101.719, accuracyMetres: 30, readAt: '2026-12-16T09:00:00+08:00' } }),
  'unplanned.json': JSON.stringify({ dutyId: null, reading: null }),
  'reading-stale.json': JSON.stringify({ reading: { latitude: 3.142, longitude: 101.719, accuracyMetres: 20, readAt: '2026-12-16T16:50:00+08:00' } }),
  'rough-away.json': JSON.stringify({ dutyId: null, reading: { latitude: 3.142, longitude: 101.719, accuracyMetres: 500, readAt: '2026-12-17T10:00:00+08:00' } }),
  'no-reading.json': JSON.stringify({ reading: null }),
};

const benSteps = [
  addLinkStep('01b30000-0000-7000-8000-00000000c009', 'kmtest-crew-link-token-0009-abcdefghijklmnop', '864209'),
  { line: 'crew register-crew-member --token kmtest-crew-link-token-0009-abcdefghijklmnop --sign-up-pin 864209 --phone +60123450209 --name "Ben" --pin 864211 --as customer', expect: 'accepted' as const, capture: { ben: 'events.0.payload.crewMemberId' } },
  { line: 'crew admit-crew-member --crew-member-id {ben} --outlet-id {outletId}', expect: 'accepted' as const },
] as const;

const publishStep = (firstDate: string, lastDate: string) => ({ line: `roster publish-roster --outlet-id {outletId} --first-date ${firstDate} --last-date ${lastDate}`, expect: 'accepted' as const, events: ['duty published'] });

const addDutyStep = (dutyId: string, crew: string, date: string, startsAt = '10:00', endsAt = '18:00') => ({
  line: `roster add-duty --duty-id ${dutyId} --outlet-id {outletId} --crew-member-id {${crew}} --business-date ${date} --starts-at ${startsAt} --ends-at ${endsAt} --role-label kitchen`,
  expect: 'accepted' as const,
  events: ['duty added'],
});

export const rosterPublish = recipe("a manager plans duties as drafts and publishes the outlet's roster: crew see only their own published duties, a change after publishing reaches them with who made it, and another outlet's roster is refused", {
  journey: 'roster.publish',
  intent: `KM Test's owner sets the roster settings and plans two kitchen duties for Aina, on 15 and 22 December, and one for Ben on the 15th. A duty for someone not on KM Test's crew is refused "unknown crew member", and an unknown role label "unknown role label". KM Test's outlet manager planning a duty at Orchard, another outlet of the group, is refused "outside your outlets". Aina sees no duty yet. The owner publishes 15 to 21 December: Aina sees her 15th's duty and not Ben's; her 22nd stays a draft. Publishing the same days again is refused "no draft duties". KM Test's outlet manager moves Aina's 15th to start at 11:00: Aina sees the new time and that the manager changed it. The owner ends it: Aina sees it ended.`,
  files,
  steps: onClock(OPEN, [
    ...shop,
    ...orchardAtSteps(ORCHARD),
    outletManagerStep(KM_MANAGER),
    ...ainaSteps,
    ...benSteps,
    settingsStep,
    addDutyStep(DUTY, 'crewMemberId', '2026-12-15'),
    addDutyStep(LATER_DUTY, 'crewMemberId', '2026-12-22'),
    addDutyStep(BEN_DUTY, 'ben', '2026-12-15'),
    { line: `roster add-duty --duty-id ${SECOND_DUTY} --outlet-id {outletId} --crew-member-id 01b30000-0000-7000-8000-0000000000ff --business-date 2026-12-15 --starts-at 10:00 --ends-at 18:00 --role-label kitchen`, expect: { refused: 'unknown crew member' } },
    { line: `roster add-duty --duty-id ${SECOND_DUTY} --outlet-id {outletId} --crew-member-id {crewMemberId} --business-date 2026-12-15 --starts-at 10:00 --ends-at 18:00 --role-label barista`, expect: { refused: 'unknown role label' } },
    { line: `roster add-duty --duty-id ${SECOND_DUTY} --outlet-id ${ORCHARD} --crew-member-id {crewMemberId} --business-date 2026-12-15 --starts-at 10:00 --ends-at 18:00 --role-label kitchen ${asKmManager}`, expect: { refused: 'outside your outlets' } },
    { line: 'roster show crew-duties --as crew:{crewMemberId}', expect: 'rows', noRow: { dutyId: DUTY } },
    { line: 'roster show duties', expect: 'rows', row: { dutyId: DUTY, crewMemberId: '{crewMemberId}', businessDate: '2026-12-15', published: false } },
    publishStep('2026-12-15', '2026-12-21'),
    { line: 'roster show crew-duties --as crew:{crewMemberId}', expect: 'rows', row: { dutyId: DUTY, businessDate: '2026-12-15', startsAt: '10:00', ended: false, changedBy: null } },
    { line: 'roster show crew-duties --as crew:{crewMemberId}', expect: 'rows', noRow: { dutyId: LATER_DUTY } },
    { line: 'roster show crew-duties --as crew:{crewMemberId}', expect: 'rows', noRow: { dutyId: BEN_DUTY } },
    { line: 'roster show crew-duties --as crew:{ben}', expect: 'rows', row: { dutyId: BEN_DUTY, crewMemberId: '{ben}' } },
    { line: 'roster publish-roster --outlet-id {outletId} --first-date 2026-12-15 --last-date 2026-12-21', expect: { refused: 'no draft duties' } },
    { line: `roster change-duty --duty-id ${DUTY} --outlet-id {outletId} --crew-member-id {crewMemberId} --business-date 2026-12-15 --starts-at 11:00 --ends-at 18:00 --role-label kitchen ${asKmManager}`, expect: 'accepted', events: ['duty changed'] },
    { line: 'roster show crew-duties --as crew:{crewMemberId}', expect: 'rows', row: { dutyId: DUTY, startsAt: '11:00', changedBy: KM_MANAGER } },
    { line: `roster end-duty --duty-id ${DUTY} --outlet-id {outletId}`, expect: 'accepted', events: ['duty ended'] },
    { line: 'roster show crew-duties --as crew:{crewMemberId}', expect: 'rows', row: { dutyId: DUTY, ended: true } },
  ]),
});

export const rosterClockInOut = recipe("crew clock in and out on their phones: late past the grace minutes and away from the outlet are recorded, never refused, and a manager corrects a time with one of the group's reasons and an explanation kept out of the log", {
  journey: 'roster.clock-in-out',
  intent: `Aina has a published kitchen duty at KM Test on 15 December from 10:00, with 5 minutes' grace. She clocks in at 10:12 from inside the outlet's radius: late by 7 minutes, here. Clocking in again is refused "crew member already clocked in". She clocks out at 18:05 with no reading. The next day she clocks in with no duty from 2 km away: on time, away. Clocking out of someone else's attendance is refused "unknown attendance". She clocks out at 17:00 with a reading from the outlet's own point taken 10 minutes before, older than the 2 minutes a reading holds: away. The day after she clocks in with a reading at the outlet's own point but 500 m rough, wider than the 150 m radius: away, never refused. The owner corrects the first clock-in to 10:00: a reason KM Test did not set is refused "unknown correction reason"; with "phone problem" and an explanation it is accepted, the times first recorded stay beside it, and the row says only that it has an explanation. The owner reads the explanation, which records who read it, then erases it; reading it again is refused "no attendance explanation", and the correction and its reason stay.`,
  files,
  steps: onClock(OPEN, [
    ...shop,
    ...ainaSteps,
    settingsStep,
    placeStep,
    addDutyStep(DUTY, 'crewMemberId', '2026-12-15'),
    publishStep('2026-12-15', '2026-12-15'),
    { line: `roster clock-in --attendance-id ${ATTENDANCE} --outlet-id {outletId} --duty-id ${DUTY} --from reading-here.json --as crew:{crewMemberId} --at 2026-12-15T10:12:00+08:00`, expect: 'accepted', events: ['clocked in'] },
    { line: 'roster show attendance --as crew:{crewMemberId}', expect: 'rows', row: { attendanceId: ATTENDANCE, dutyId: DUTY, lateMinutes: 7, placeIn: 'here', clockedOutAt: null } },
    { line: `roster clock-in --attendance-id ${UNPLANNED} --outlet-id {outletId} --from unplanned.json --as crew:{crewMemberId} --at 2026-12-15T10:20:00+08:00`, expect: { refused: 'crew member already clocked in' } },
    { line: `roster clock-out --attendance-id ${ATTENDANCE} --outlet-id {outletId} --from no-reading.json --as crew:{crewMemberId} --at 2026-12-15T18:05:00+08:00`, expect: 'accepted', events: ['clocked out'] },
    { line: 'roster show attendance', expect: 'rows', row: { attendanceId: ATTENDANCE, placeOut: 'no reading' } },
    { line: `roster clock-in --attendance-id ${UNPLANNED} --outlet-id {outletId} --from unplanned-away.json --as crew:{crewMemberId} --at 2026-12-16T09:00:00+08:00`, expect: 'accepted', events: ['clocked in'] },
    { line: 'roster show attendance', expect: 'rows', row: { attendanceId: UNPLANNED, dutyId: null, lateMinutes: 0, placeIn: 'away' } },
    ...benSteps,
    { line: `roster clock-out --attendance-id ${UNPLANNED} --outlet-id {outletId} --from no-reading.json --as crew:{ben}`, expect: { refused: 'unknown attendance' } },
    { line: `roster clock-out --attendance-id ${UNPLANNED} --outlet-id {outletId} --from reading-stale.json --as crew:{crewMemberId} --at 2026-12-16T17:00:00+08:00`, expect: 'accepted', events: ['clocked out'] },
    { line: 'roster show attendance', expect: 'rows', row: { attendanceId: UNPLANNED, placeIn: 'away', placeOut: 'away' } },
    { line: `roster clock-in --attendance-id ${ROUGH} --outlet-id {outletId} --from rough-away.json --as crew:{crewMemberId} --at 2026-12-17T10:00:00+08:00`, expect: 'accepted', events: ['clocked in'] },
    { line: 'roster show attendance', expect: 'rows', row: { attendanceId: ROUGH, placeIn: 'away' } },
    { line: `roster correct-attendance --attendance-id ${ATTENDANCE} --outlet-id {outletId} --clocked-in-at 2026-12-15T10:00:00+08:00 --clocked-out-at 2026-12-15T18:05:00+08:00 --reason-code "flat tyre" --explanation "Phone flat at the door"`, expect: { refused: 'unknown correction reason' } },
    { line: `roster correct-attendance --attendance-id ${ATTENDANCE} --outlet-id {outletId} --clocked-in-at 2026-12-15T10:00:00+08:00 --clocked-out-at 2026-12-15T18:05:00+08:00 --reason-code "phone problem" --explanation "Phone flat at the door"`, expect: 'accepted', events: ['attendance corrected'] },
    { line: 'roster show attendance', expect: 'rows', row: { attendanceId: ATTENDANCE, lateMinutes: 7, correction: { clockedInAt: '2026-12-15T10:00:00+08:00', reasonCode: 'phone problem', explained: true } } },
    { line: 'roster show attendance', expect: 'rows', noRow: { attendanceId: ATTENDANCE, correction: { explanation: 'Phone flat at the door' } } },
    { line: `roster reveal-attendance-explanation --attendance-id ${ATTENDANCE} --outlet-id {outletId}`, expect: 'accepted', events: ['attendance explanation revealed'] },
    { line: `roster erase-attendance-explanation --attendance-id ${ATTENDANCE} --outlet-id {outletId}`, expect: 'accepted', events: ['attendance explanation erased'] },
    { line: 'roster show attendance', expect: 'rows', row: { attendanceId: ATTENDANCE, correction: { reasonCode: 'phone problem', explained: false } } },
    { line: `roster reveal-attendance-explanation --attendance-id ${ATTENDANCE} --outlet-id {outletId}`, expect: { refused: 'no attendance explanation' } },
  ]),
});

export const rosterLeave = recipe('crew ask for leave of a kind the group set, with a note kept out of the log; a manager approves or declines it, and approved leave takes them off their duties on those days, which show as uncovered', {
  journey: 'roster.leave',
  intent: 'KM Test lets one leave request cover at most 14 days. Aina has published duties on 20 and 22 December, and has offered the 20th to Ben. She asks for annual leave on 20 and 21 December with a note: it waits on a manager, and its row says only that it has a note. A kind KM Test did not set is refused "unknown leave kind", and 15 days "too many days". The owner reads the note, which records who read it, and approves the leave: her 20th shows as uncovered, to the owner and to her, her offer of it to Ben lapses, and her 22nd stays covered. Deciding it again is refused "leave already decided". The owner erases the note; reading it again is refused "no leave reason". Her second request, medical on 28 December, is declined.',
  files,
  steps: onClock(OPEN, [
    ...shop,
    ...ainaSteps,
    ...benSteps,
    { line: 'roster set-roster-settings --grace-minutes 5 --leave-kinds annual,medical --most-leave-days 14 --from settings.json', expect: 'accepted', events: ['roster settings set'] },
    addDutyStep(DUTY, 'crewMemberId', '2026-12-20'),
    addDutyStep(LATER_DUTY, 'crewMemberId', '2026-12-22'),
    publishStep('2026-12-20', '2026-12-22'),
    { line: `roster offer-duty --offer-id ${OFFER} --duty-id ${DUTY} --to-crew-member-id {ben} --as crew:{crewMemberId}`, expect: 'accepted', events: ['duty offered'] },
    { line: `roster ask-for-leave --leave-id ${LEAVE} --outlet-id {outletId} --first-date 2026-12-20 --last-date 2026-12-21 --kind annual --note "Family wedding" --as crew:{crewMemberId}`, expect: 'accepted', events: ['leave asked'] },
    { line: `roster ask-for-leave --leave-id ${SECOND_LEAVE} --outlet-id {outletId} --first-date 2026-12-28 --last-date 2026-12-28 --kind sabbatical --note family --as crew:{crewMemberId}`, expect: { refused: 'unknown leave kind' } },
    { line: `roster ask-for-leave --leave-id ${SECOND_LEAVE} --outlet-id {outletId} --first-date 2026-12-24 --last-date 2027-01-07 --kind annual --note family --as crew:{crewMemberId}`, expect: { refused: 'too many days' } },
    { line: 'roster show leave-requests --as crew:{crewMemberId}', expect: 'rows', row: { leaveId: LEAVE, firstDate: '2026-12-20', lastDate: '2026-12-21', kind: 'annual', noted: true, status: 'asked' } },
    { line: `roster reveal-leave-reason --leave-id ${LEAVE} --outlet-id {outletId}`, expect: 'accepted', events: ['leave reason revealed'] },
    { line: `roster grant-leave --leave-id ${LEAVE} --outlet-id {outletId}`, expect: 'accepted', events: ['leave granted', 'duty uncovered', 'duty offer lapsed'] },
    { line: 'roster show duties', expect: 'rows', row: { dutyId: DUTY, crewMemberId: '{crewMemberId}', uncovered: true } },
    { line: 'roster show duties', expect: 'rows', row: { dutyId: LATER_DUTY, uncovered: false } },
    { line: 'roster show crew-duties --as crew:{crewMemberId}', expect: 'rows', row: { dutyId: DUTY, uncovered: true } },
    { line: 'roster show duty-offers-received --as crew:{ben}', expect: 'rows', row: { offerId: OFFER, status: 'lapsed' } },
    { line: 'roster show offered-duties --as crew:{ben}', expect: 'rows', noRow: { offeredTo: '{ben}' } },
    { line: `roster decline-leave --leave-id ${LEAVE} --outlet-id {outletId}`, expect: { refused: 'leave already decided' } },
    { line: 'roster show leave-requests --as crew:{crewMemberId}', expect: 'rows', row: { leaveId: LEAVE, status: 'granted' } },
    { line: `roster erase-leave-reason --leave-id ${LEAVE} --outlet-id {outletId}`, expect: 'accepted', events: ['leave reason erased'] },
    { line: 'roster show leave-requests', expect: 'rows', row: { leaveId: LEAVE, noted: false } },
    { line: `roster reveal-leave-reason --leave-id ${LEAVE} --outlet-id {outletId}`, expect: { refused: 'no leave reason' } },
    { line: `roster ask-for-leave --leave-id ${SECOND_LEAVE} --outlet-id {outletId} --first-date 2026-12-28 --last-date 2026-12-28 --kind medical --note fever --as crew:{crewMemberId}`, expect: 'accepted', events: ['leave asked'] },
    { line: `roster decline-leave --leave-id ${SECOND_LEAVE} --outlet-id {outletId}`, expect: 'accepted', events: ['leave declined'] },
    { line: 'roster show leave-requests', expect: 'rows', row: { leaveId: SECOND_LEAVE, status: 'declined' } },
  ]),
});

export const rosterDutySwap = recipe('a crew member offers a duty to a colleague, who accepts, and a manager approves the swap: the duty moves to the colleague', {
  journey: 'roster.duty-swap',
  intent: "Aina has a published duty on 15 December. Offering it to herself is refused \"same crew member\". Ben sees no duty offered to him. She offers it to Ben and he accepts, but the owner then moves the duty to 11:00: the offer lapses, approving it is refused \"duty offer not taken\", and the duty stays hers. She offers it to Ben again: he sees the offer, with its day, and accepts it. The owner approves the swap: the duty is Ben's, he sees it and Aina no longer does, and it no longer shows as offered to him. Ben offers it back to Aina and she declines, and it no longer shows as offered to her; a second offer from Ben is withdrawn before Aina answers, and approving it is refused \"duty offer not taken\".",
  files,
  steps: onClock(OPEN, [
    ...shop,
    ...ainaSteps,
    ...benSteps,
    settingsStep,
    addDutyStep(DUTY, 'crewMemberId', '2026-12-15'),
    publishStep('2026-12-15', '2026-12-15'),
    { line: `roster offer-duty --offer-id ${OFFER} --duty-id ${DUTY} --to-crew-member-id {crewMemberId} --as crew:{crewMemberId}`, expect: { refused: 'same crew member' } },
    { line: 'roster show offered-duties --as crew:{ben}', expect: 'rows', noRow: { dutyId: DUTY } },
    { line: `roster offer-duty --offer-id ${LAPSED_OFFER} --duty-id ${DUTY} --to-crew-member-id {ben} --as crew:{crewMemberId}`, expect: 'accepted', events: ['duty offered'] },
    { line: `roster take-duty-offer --offer-id ${LAPSED_OFFER} --as crew:{ben}`, expect: 'accepted', events: ['duty offer taken'] },
    { line: `roster change-duty --duty-id ${DUTY} --outlet-id {outletId} --crew-member-id {crewMemberId} --business-date 2026-12-15 --starts-at 11:00 --ends-at 18:00 --role-label kitchen`, expect: 'accepted', events: ['duty changed', 'duty offer lapsed'] },
    { line: 'roster show duty-offers-received --as crew:{ben}', expect: 'rows', row: { offerId: LAPSED_OFFER, status: 'lapsed' } },
    { line: `roster approve-duty-swap --offer-id ${LAPSED_OFFER} --outlet-id {outletId}`, expect: { refused: 'duty offer not taken' } },
    { line: 'roster show crew-duties --as crew:{crewMemberId}', expect: 'rows', row: { dutyId: DUTY, crewMemberId: '{crewMemberId}', startsAt: '11:00' } },
    { line: `roster offer-duty --offer-id ${OFFER} --duty-id ${DUTY} --to-crew-member-id {ben} --as crew:{crewMemberId}`, expect: 'accepted', events: ['duty offered'] },
    { line: 'roster show duty-offers-received --as crew:{ben}', expect: 'rows', row: { offerId: OFFER, dutyId: DUTY, fromCrewMemberId: '{crewMemberId}', status: 'offered' } },
    { line: 'roster show offered-duties --as crew:{ben}', expect: 'rows', row: { dutyId: DUTY, businessDate: '2026-12-15', offeredTo: '{ben}' } },
    { line: `roster take-duty-offer --offer-id ${OFFER} --as crew:{ben}`, expect: 'accepted', events: ['duty offer taken'] },
    { line: `roster approve-duty-swap --offer-id ${OFFER} --outlet-id {outletId}`, expect: 'accepted', events: ['duty swapped'] },
    { line: 'roster show crew-duties --as crew:{ben}', expect: 'rows', row: { dutyId: DUTY, crewMemberId: '{ben}' } },
    { line: 'roster show crew-duties --as crew:{crewMemberId}', expect: 'rows', noRow: { dutyId: DUTY } },
    { line: 'roster show offered-duties --as crew:{ben}', expect: 'rows', noRow: { dutyId: DUTY } },
    { line: `roster offer-duty --offer-id ${SECOND_OFFER} --duty-id ${DUTY} --to-crew-member-id {crewMemberId} --as crew:{ben}`, expect: 'accepted', events: ['duty offered'] },
    { line: `roster decline-duty-offer --offer-id ${SECOND_OFFER} --as crew:{crewMemberId}`, expect: 'accepted', events: ['duty offer declined'] },
    { line: 'roster show offered-duties --as crew:{crewMemberId}', expect: 'rows', noRow: { dutyId: DUTY } },
    { line: `roster offer-duty --offer-id 01b40000-0000-7000-8000-00000000f003 --duty-id ${DUTY} --to-crew-member-id {crewMemberId} --as crew:{ben}`, expect: 'accepted', events: ['duty offered'] },
    { line: 'roster withdraw-duty-offer --offer-id 01b40000-0000-7000-8000-00000000f003 --as crew:{ben}', expect: 'accepted', events: ['duty offer withdrawn'] },
    { line: 'roster approve-duty-swap --offer-id 01b40000-0000-7000-8000-00000000f003 --outlet-id {outletId}', expect: { refused: 'duty offer not taken' } },
  ]),
});

export const rosterCrewMemberEnded = recipe("a crew member who is ended comes off the roster: their duties from that day on show as uncovered, and every open duty offer from or to them lapses", {
  intent: "Aina has published kitchen duties at KM Test on 15 and 22 December and Ben one on the 22nd. She offers her 22nd to Ben, and Ben offers his to her. On 16 December a manager ends Aina, and the uncover-ended-crew-member process takes her off the roster: her 22nd shows as uncovered, her 15th, already past, stays as it was, and both offers lapse. Ben's duty stays his.",
  files,
  steps: onClock(OPEN, [
    ...shop,
    ...ainaSteps,
    ...benSteps,
    settingsStep,
    addDutyStep(DUTY, 'crewMemberId', '2026-12-15'),
    addDutyStep(LATER_DUTY, 'crewMemberId', '2026-12-22'),
    addDutyStep(BEN_DUTY, 'ben', '2026-12-22', '11:00', '19:00'),
    publishStep('2026-12-15', '2026-12-22'),
    { line: `roster offer-duty --offer-id ${OFFER} --duty-id ${LATER_DUTY} --to-crew-member-id {ben} --as crew:{crewMemberId}`, expect: 'accepted', events: ['duty offered'] },
    { line: `roster offer-duty --offer-id ${BEN_OFFER} --duty-id ${BEN_DUTY} --to-crew-member-id {crewMemberId} --as crew:{ben}`, expect: 'accepted', events: ['duty offered'] },
    { line: 'roster show open-rosters', expect: 'rows', row: { outletId: '{outletId}', offers: [{ offerId: OFFER, status: 'offered' }, { offerId: BEN_OFFER, status: 'offered' }] } },
    { line: 'crew end-crew-member --crew-member-id {crewMemberId} --outlet-id {outletId} --at 2026-12-16T09:00:00+08:00', expect: 'accepted' },
    { line: 'roster show duties', expect: 'rows', row: { dutyId: LATER_DUTY, crewMemberId: '{crewMemberId}', uncovered: true } },
    { line: 'roster show duties', expect: 'rows', row: { dutyId: DUTY, uncovered: false } },
    { line: 'roster show duties', expect: 'rows', row: { dutyId: BEN_DUTY, crewMemberId: '{ben}', uncovered: false } },
    { line: 'roster show duty-offers', expect: 'rows', row: { offerId: OFFER, status: 'lapsed' } },
    { line: 'roster show duty-offers', expect: 'rows', row: { offerId: BEN_OFFER, status: 'lapsed' } },
    { line: 'roster show open-rosters', expect: 'rows', row: { outletId: '{outletId}', offers: [] } },
  ]),
});
