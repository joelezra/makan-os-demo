import { useEffect, useState } from 'react';
import { Button, Form, LinesField, Notice, Row, Screen, Section, Text, TextField, ToSignIn, Unanswered, fieldProblem, newCommandId, sayNoAnswer, useShown, type PageProps, type Problem } from '@makan/command-center/kit';
import { CORRECTION_REASON_COUNT, DEFAULT_CORRECTION_REASONS, DEFAULT_LEAVE_KINDS, GRACE_MINUTES, LEAVE_KIND_COUNT, MOST_LEAVE_DAYS, RADIUS_METRES, READING_WAIT_MS, ROLE_LABEL_COUNT, type routes } from '../domain/values.ts';
import { OutletPick } from './outlet-pick.tsx';
import { useOffice } from './office.ts';
import { office } from './office.strings.ts';
import { roster, rosterSends } from './reads.ts';

interface RoleLine {
  readonly label: string;
  readonly department: string;
}

const LABEL_LENGTH = 32;
const DEPARTMENT_LENGTH = 64;

const wholeIn = (text: string, range: { readonly min: number; readonly max: number }): number | null => {
  const value = Number(text);
  return /^\d+$/.test(text.trim()) && value >= range.min && value <= range.max ? value : null;
};

const twice = (names: readonly string[]): boolean => new Set(names).size !== names.length;

/**
 * `/roster/settings` (routes.rosterSettings): the group's roster settings
 * (grace minutes, role labels with the KDS department each is measured on,
 * kinds of leave, the most days one leave request covers, the reasons a
 * manager picks from when correcting an attendance) and each outlet's
 * clock-in place, read from this device
 * standing at the outlet (J02).
 */
export default function RosterSettingsPage({ groupId }: PageProps<typeof routes.rosterSettings>) {
  const words = office.settings;
  const { staff, outlets, outletId, pickOutlet } = useOffice(groupId);
  const settings = useShown(roster, groupId, 'roster-settings');
  const places = useShown(roster, groupId, 'clock-in-places');
  const current = settings.rows[0];
  const [grace, setGrace] = useState(String(GRACE_MINUTES.default));
  const [roles, setRoles] = useState<readonly RoleLine[]>([]);
  const [kinds, setKinds] = useState<readonly string[]>([...DEFAULT_LEAVE_KINDS]);
  const [leaveDays, setLeaveDays] = useState(String(MOST_LEAVE_DAYS.default));
  const [reasons, setReasons] = useState<readonly string[]>([...DEFAULT_CORRECTION_REASONS]);
  const [problem, setProblem] = useState<{ readonly grace?: Problem; readonly roles?: Problem; readonly kinds?: Problem; readonly leaveDays?: Problem; readonly reasons?: Problem }>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [commandId, setCommandId] = useState(newCommandId);

  useEffect(() => {
    if (current === undefined) return;
    setGrace(String(current.graceMinutes));
    setRoles(current.roleLabels.map((setting) => ({ label: setting.label, department: setting.department ?? '' })));
    setKinds(current.leaveKinds);
    setLeaveDays(String(current.mostLeaveDays));
    setReasons(current.correctionReasons);
  }, [current]);

  const save = async () => {
    const graceMinutes = wholeIn(grace, GRACE_MINUTES);
    const mostLeaveDays = wholeIn(leaveDays, MOST_LEAVE_DAYS);
    const roleLabels = roles.filter((line) => line.label.trim() !== '').map((line) => ({ label: line.label.trim(), department: line.department.trim() === '' ? null : line.department.trim() }));
    const leaveKinds = kinds.map((kind) => kind.trim()).filter((kind) => kind !== '');
    const correctionReasons = reasons.map((reason) => reason.trim()).filter((reason) => reason !== '');
    const found = {
      ...(graceMinutes === null ? { grace: fieldProblem(words.graceInvalid(GRACE_MINUTES.min, GRACE_MINUTES.max)) } : {}),
      ...(mostLeaveDays === null ? { leaveDays: fieldProblem(words.mostLeaveDaysInvalid(MOST_LEAVE_DAYS.min, MOST_LEAVE_DAYS.max)) } : {}),
      ...(twice(roleLabels.map((line) => line.label)) ? { roles: fieldProblem(words.namedTwice) } : {}),
      ...(leaveKinds.length === 0 ? { kinds: fieldProblem(words.leaveKindsEmpty) } : twice(leaveKinds) ? { kinds: fieldProblem(words.namedTwice) } : {}),
      ...(correctionReasons.length < CORRECTION_REASON_COUNT.min ? { reasons: fieldProblem(words.correctionReasonsEmpty) } : twice(correctionReasons) ? { reasons: fieldProblem(words.namedTwice) } : {}),
    };
    setProblem(found);
    if (Object.keys(found).length > 0 || graceMinutes === null || mostLeaveDays === null) return;
    setBusy(true);
    setFailure(undefined);
    setSaved(false);
    const answer = await rosterSends.issue(groupId, 'set roster settings', { graceMinutes, roleLabels, leaveKinds, mostLeaveDays, correctionReasons }, commandId, { rereads: ['roster-settings'] });
    setBusy(false);
    if (answer instanceof Unanswered) {
      setFailure(sayNoAnswer(answer));
      return;
    }
    setCommandId(newCommandId());
    if (answer.outcome !== 'accepted') {
      setFailure(office.common.failed);
      return;
    }
    setSaved(true);
    settings.reread();
  };

  const setRole = (index: number, line: RoleLine) => {
    setRoles(roles.map((old, at) => (at === index ? line : old)));
    setProblem({});
  };

  return (
    <Screen kind="office" configures title={words.title} lead={words.lead} staff={{ groupId, who: staff }}>
      {settings.state === 'signed out' && <ToSignIn />}
      {settings.state === 'failed' && <Notice tone="error">{office.common.loadFailed}</Notice>}
      <Form onSubmit={() => void save()} submit={words.save} busy={busy} busyLabel={office.common.saving} failure={failure}>
        <TextField
          label={words.grace}
          hint={words.graceHint(GRACE_MINUTES.min, GRACE_MINUTES.max)}
          error={problem.grace}
          width="short"
          inputMode="numeric"
          value={grace}
          onChange={(event) => {
            setGrace(event.target.value);
            setProblem({});
          }}
        />
        <Section title={words.roles} lead={words.rolesLead} look="plain">
          {roles.map((line, index) => (
            <Row key={index}>
              <TextField
                label={words.roleLabel}
                maxLength={LABEL_LENGTH}
                value={line.label}
                onChange={(event) => {
                  setRole(index, { ...line, label: event.target.value });
                }}
              />
              <TextField
                label={words.department}
                hint={words.departmentHint}
                maxLength={DEPARTMENT_LENGTH}
                value={line.department}
                onChange={(event) => {
                  setRole(index, { ...line, department: event.target.value });
                }}
              />
              <Button
                variant="secondary"
                onClick={() => {
                  setRoles(roles.filter((_line, at) => at !== index));
                }}
              >
                {words.removeRole}
              </Button>
            </Row>
          ))}
          {problem.roles !== undefined && <Notice tone="error">{words.namedTwice}</Notice>}
          {roles.length < ROLE_LABEL_COUNT && (
            <Button
              variant="secondary"
              onClick={() => {
                setRoles([...roles, { label: '', department: '' }]);
              }}
            >
              {words.addRole}
            </Button>
          )}
        </Section>
        <LinesField
          legend={words.leaveKinds}
          hint={words.leaveKindsHint}
          error={problem.kinds}
          lines={kinds}
          onLines={(lines) => {
            setKinds(lines);
            setProblem({});
          }}
          max={LEAVE_KIND_COUNT}
          maxLength={LABEL_LENGTH}
          words={words.lineWords}
        />
        <TextField
          label={words.mostLeaveDays}
          hint={words.mostLeaveDaysHint(MOST_LEAVE_DAYS.min, MOST_LEAVE_DAYS.max)}
          error={problem.leaveDays}
          width="short"
          inputMode="numeric"
          value={leaveDays}
          onChange={(event) => {
            setLeaveDays(event.target.value);
            setProblem({});
          }}
        />
        <LinesField
          legend={words.correctionReasons}
          hint={words.correctionReasonsHint}
          error={problem.reasons}
          lines={reasons}
          onLines={(lines) => {
            setReasons(lines);
            setProblem({});
          }}
          max={CORRECTION_REASON_COUNT.max}
          maxLength={LABEL_LENGTH}
          words={words.reasonLineWords}
        />
      </Form>
      {saved && <Notice tone="info">{words.saved}</Notice>}
      {outletId !== '' && <ClockInPlace key={outletId} groupId={groupId} outletId={outletId} outlets={outlets.rows} onPick={pickOutlet} place={places.rows.find((row) => row.outletId === outletId)} onSaved={places.reread} />}
    </Screen>
  );
}

function ClockInPlace({
  groupId,
  outletId,
  outlets,
  onPick,
  place,
  onSaved,
}: {
  readonly groupId: string;
  readonly outletId: string;
  readonly outlets: readonly { readonly outletId: string; readonly name: string }[];
  readonly onPick: (outletId: string) => void;
  readonly place: { readonly point: { readonly latitude: number; readonly longitude: number }; readonly radiusMetres: number } | undefined;
  readonly onSaved: () => void;
}) {
  const words = office.settings;
  const [radius, setRadius] = useState(String(place?.radiusMetres ?? RADIUS_METRES.default));
  const [problem, setProblem] = useState<Problem>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [saved, setSaved] = useState(false);

  const setHere = async () => {
    const radiusMetres = wholeIn(radius, RADIUS_METRES);
    if (radiusMetres === null) {
      setProblem(fieldProblem(words.radiusInvalid(RADIUS_METRES.min, RADIUS_METRES.max)));
      return;
    }
    setBusy(true);
    setFailure(undefined);
    setSaved(false);
    const point = await new Promise<{ latitude: number; longitude: number } | null>((resolve) => {
      if (!('geolocation' in navigator)) {
        resolve(null);
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (position) => {
          resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude });
        },
        () => {
          resolve(null);
        },
        { enableHighAccuracy: true, timeout: READING_WAIT_MS, maximumAge: 0 },
      );
    });
    if (point === null) {
      setBusy(false);
      setFailure(words.noReading);
      return;
    }
    const answer = await rosterSends.issue(groupId, 'set clock-in place', { outletId, point, radiusMetres }, newCommandId(), { rereads: ['clock-in-places'] });
    setBusy(false);
    if (answer instanceof Unanswered) {
      setFailure(sayNoAnswer(answer));
      return;
    }
    if (answer.outcome !== 'accepted') {
      setFailure(office.common.failed);
      return;
    }
    setSaved(true);
    onSaved();
  };

  return (
    <Section title={words.place} lead={words.placeLead}>
      <OutletPick outlets={outlets} outletId={outletId} onPick={onPick} />
      <Text tone={place === undefined ? 'muted' : 'body'}>{place === undefined ? words.placeUnset : words.placeSet(place.point.latitude.toFixed(5), place.point.longitude.toFixed(5), place.radiusMetres)}</Text>
      <Form onSubmit={() => void setHere()} submit={words.useHere} busy={busy} busyLabel={words.locating} failure={failure} submitVariant="secondary">
        <TextField
          label={words.radius}
          hint={words.radiusHint(RADIUS_METRES.min, RADIUS_METRES.max)}
          error={problem}
          width="short"
          inputMode="numeric"
          value={radius}
          onChange={(event) => {
            setRadius(event.target.value);
            setProblem(undefined);
          }}
        />
      </Form>
      {saved && <Notice tone="info">{words.placeSaved}</Notice>}
    </Section>
  );
}
