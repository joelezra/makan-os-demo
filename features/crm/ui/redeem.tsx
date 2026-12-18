import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Camera, CardChoice, Done, Form, Loading, Notice, Unanswered, sayNoAnswer, Screen, Section, SelectField, Text, TextField, canIssue, command, currentStaff, fieldProblem, newCommandId, newSecret, strings, marketFormat, toSignIn, type AtStation, type MarketFormat, type PageProps, type Problem, type SignedIn, rowsOf, SignedOut } from '@makan/command-center/kit';
import type { OutletRow, StationRow } from '../../organisation/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { marketAt } from '@makan/contracts/client';
import { MEMBER_PASS_PATTERN, type routes } from '../domain/values.ts';
import { freeSlug } from './slug.ts';
import { marketOfFaces, useFaces } from './face.ts';
import { keepStation, storedStation, useStaffFrame, type Bound } from './station.ts';
import { t } from './strings.ts';
import { VoucherCard, summaryOf, type VoucherView } from './vouchers.tsx';
import { crm, organisation } from './reads.ts';

/**
 * `/crm/redeem` (routes.redeem): the cashier station. A signed-in
 * manager sets the device up once: the outlet it is at and its name
 * (`bind station`, role cashier), with a token the device keeps. From then on
 * every call goes through that station, so staff never pick the outlet: they
 * sign in once per shift, scan the member QR with the camera or a QR scanner
 * that types into the field, pick one of the member's usable vouchers and
 * redeem it with one tap (`identify member`, then `redeem voucher` on that
 * identification). The cloud records the station, its outlet and the staff
 * signed in, and refuses in plain words whatever the voucher's terms do not
 * allow now; the member stays on screen to pick another.
 */

type Refusal = keyof typeof t.redeem.refused;

interface Found {
  readonly identificationId: string;
  readonly who: string;
  readonly vouchers: readonly VoucherView[];
}

interface Redeemed {
  readonly voucher: string;
  readonly at: string;
}

type Step = { readonly kind: 'scan' } | ({ readonly kind: 'member' } & Found) | ({ readonly kind: 'done' } & Redeemed);


/** The station the cloud no longer knows by this device's token, or no longer as a cashier station: the device must be set up again. */
class Unbound extends Error {}


interface Setup {
  readonly outlets: readonly OutletRow[];
  readonly stations: readonly StationRow[];
}

export default function RedeemPage({ groupId }: PageProps<typeof routes.redeem>) {
  const [staff, setStaff] = useState<SignedIn | null>(null);
  const faces = useFaces(groupId);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [bound, setBound] = useState<Bound | null>(() => storedStation(groupId));
  const [changing, setChanging] = useState(false);
  const [step, setStep] = useState<Step>({ kind: 'scan' });
  const [problem, setProblem] = useState<string>();
  /** Why the voucher picked cannot be used now: its terms, not a fault. */
  const [refusal, setRefusal] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [camera, setCamera] = useState(false);

  const fail = useCallback(
    (error: unknown) => {
      if (error instanceof SignedOut) toSignIn();
      else if (error instanceof Unbound) {
        keepStation(groupId, null);
        setBound(null);
        setStep({ kind: 'scan' });
        setProblem(t.redeem.stationGone);
      } else setProblem(error instanceof Unanswered ? sayNoAnswer(error) : t.redeem.loadFailed);
    },
    [groupId],
  );

  const load = useCallback(async () => {
    try {
      const [who, outlets, stations] = await Promise.all([
        currentStaff(),
        organisation.show(groupId, ORGANISATION.outlets, {
          limit: 500,
        }).then((o) => rowsOf(o)),
        organisation.show(groupId, ORGANISATION.stations, {
          limit: 500,
        }).then((o) => rowsOf(o)),
      ]);
      if (who === null) throw new SignedOut();
      setStaff(who);
      setSetup({ outlets, stations });
    } catch (error) {
      fail(error);
    }
  }, [groupId, fail]);

  useEffect(() => {
    void load();
  }, [load]);

  const station = setup?.stations.find((row) => row.stationId === bound?.stationId && row.role === 'cashier');
  const outlet = setup?.outlets.find((row) => row.outletId === station?.outletId);
  const outletName = outlet?.name ?? '';
  /** The counter is at an outlet: its market (the group's unless the outlet named another) writes the money, dates and the time redeemed. */
  const format = marketFormat(marketAt(outlet, marketOfFaces(faces).market));
  const at: AtStation | null = bound === null || station === undefined ? null : { station: bound.token };
  /** Binding a device to an outlet is a manager's; a cashier on a device nobody set up is told to ask one. */
  const mayBind = canIssue(staff, ORGANISATION.feature, ORGANISATION.bindStation);
  const settingUp = setup !== null && mayBind && (at === null || changing);

  const identify = async (pass: string) => {
    if (at === null || busy) return;
    setBusy(true);
    setProblem(undefined);
    setRefusal(undefined);
    try {
      const outcome = await command(groupId, 'crm', 'identify-member', { pass }, newCommandId(), at);
      if (outcome.outcome === 'unauthenticated' && outcome.refusal === 'unknown station') throw new Unbound();
      if (outcome.outcome === 'refused' && outcome.refusal === 'not at a cashier station') throw new Unbound();
      if (outcome.outcome === 'unauthenticated' || outcome.outcome === 'not allowed') throw new SignedOut();
      if (outcome.outcome !== 'accepted') {
        setProblem(t.redeem.unknownPass);
        return;
      }
      const { identificationId, memberId } = outcome.events.find((event) => event.kind === 'member identified')?.payload as { identificationId: string; memberId: string };
      const [members, vouchers] = await Promise.all([
        crm.show(groupId, 'members', { memberId }).then(rowsOf),
        crm.show(groupId, 'vouchers', {
          memberId,
          status: 'usable',
          limit: 100,
        }).then((o) => rowsOf(o)),
      ]);
      const identity = members[0]?.identity;
      const who = [identity?.name, identity?.phone].filter(Boolean).join(' · ') || t.redeem.noName;
      setStep({ kind: 'member', identificationId, who, vouchers });
    } catch (error) {
      if (error instanceof SignedOut || error instanceof Unbound) fail(error);
      else setProblem(error instanceof Unanswered ? sayNoAnswer(error) : t.redeem.unknownPass);
    } finally {
      setBusy(false);
    }
  };

  const frame = useStaffFrame(groupId, staff);
  const shown = station !== undefined && !changing;
  return (
    <Screen
      kind="counter"
      configures={settingUp}
      title={t.redeem.title}
      staff={frame}
      {...(shown && {
        lead: t.redeem.stationAt(outletName, station.name),
        leadTestId: 'cashier-station',
      })}
      actions={
        shown &&
        mayBind && (
          <Button
            variant="quiet"
            onClick={() => {
              setChanging(true);
            }}
          >
            {t.redeem.change}
          </Button>
        )
      }
    >
      {problem !== undefined && <Notice tone="error">{problem}</Notice>}
      {refusal !== undefined && <Notice tone="warning">{refusal}</Notice>}
      {setup !== null && setup.outlets.length === 0 && <Notice tone="warning">{t.redeem.noOutlets}</Notice>}
      {setup !== null && !mayBind && at === null && <Notice tone="warning">{t.redeem.askManager}</Notice>}
      {settingUp && setup.outlets.length > 0 && (
        <StationSetup
          groupId={groupId}
          setup={setup}
          current={station}
          onBound={(next) => {
            keepStation(groupId, next);
            setBound(next);
            setChanging(false);
            setProblem(undefined);
            setRefusal(undefined);
            void load();
          }}
          onCancel={
            station === undefined
              ? undefined
              : () => {
                  setChanging(false);
                }
          }
        />
      )}
      {at !== null && !changing && step.kind === 'scan' && <Scan busy={busy} camera={camera} onCamera={setCamera} onPass={(pass) => void identify(pass)} />}
      {at !== null && !changing && step.kind === 'member' && (
        <Member
          groupId={groupId}
          format={format}
          at={at}
          found={step}
          onRefused={setRefusal}
          onFailed={setProblem}
          onPicked={() => {
            setProblem(undefined);
            setRefusal(undefined);
          }}
          onUnbound={() => {
            fail(new Unbound());
          }}
          onRedeemed={(redeemed) => {
            setProblem(undefined);
            setRefusal(undefined);
            setStep({ kind: 'done', ...redeemed });
          }}
          onDone={(text) => {
            setProblem(text);
            setRefusal(undefined);
            setStep({ kind: 'scan' });
          }}
        />
      )}
      {at !== null && !changing && step.kind === 'done' && (
        <Done title={t.redeem.redeemed} lines={[{ text: step.voucher, testId: 'redeemed', strong: true }, { text: t.redeem.redeemedAt(outletName, step.at) }]}>
          <Button
            wide
            autoFocus
            onClick={() => {
              setStep({ kind: 'scan' });
            }}
          >
            {t.redeem.nextCustomer}
          </Button>
        </Done>
      )}
    </Screen>
  );
}

function StationSetup({
  groupId,
  setup,
  current,
  onBound,
  onCancel,
}: {
  readonly groupId: string;
  readonly setup: Setup;
  readonly current: StationRow | undefined;
  readonly onBound: (bound: Bound) => void;
  readonly onCancel: (() => void) | undefined;
}) {
  const [outletId, setOutletId] = useState(current?.outletId ?? (setup.outlets.length === 1 ? (setup.outlets[0]?.outletId ?? '') : ''));
  const [name, setName] = useState(current?.name ?? '');
  const [problems, setProblems] = useState<{
    readonly outlet?: Problem;
    readonly name?: Problem;
  }>({});
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const pending = useRef<{
    readonly commandId: string;
    readonly bound: Bound;
  } | null>(null);

  const submit = async () => {
    if (busy) return;
    const outlet = setup.outlets.find((row) => row.outletId === outletId);
    const found = {
      ...(outlet === undefined && {
        outlet: fieldProblem(t.redeem.outletMissing),
      }),
      ...(name.trim() === '' && {
        name: fieldProblem(t.redeem.stationNameMissing),
      }),
    };
    setProblems(found);
    if (outlet === undefined || name.trim() === '') return;
    // A station stays at its outlet: a device moved to another outlet is set up as a new station.
    const stays = current?.outletId === outletId ? current.stationId : undefined;
    const taken = new Set(setup.stations.filter((row) => row.stationId !== stays).map((row) => row.stationId));
    pending.current ??= {
      commandId: newCommandId(),
      bound: {
        stationId:
          stays ??
          freeSlug(`${outlet.name} ${name}`, taken, {
            max: 32,
            fallback: 'cashier',
          }).replace(/^(?=[^a-z])/, 's-'),
        token: newSecret(),
      },
    };
    const { commandId, bound } = pending.current;
    setBusy(true);
    setFailure(undefined);
    try {
      const outcome = await command(
        groupId,
        ORGANISATION.feature,
        ORGANISATION.bindStation,
        {
          stationId: bound.stationId,
          outletId,
          name: name.trim(),
          role: 'cashier',
          token: bound.token,
        },
        commandId,
      );
      if (outcome.outcome === 'unauthenticated' || outcome.outcome === 'not allowed') {
        toSignIn();
        return;
      }
      if (outcome.outcome === 'refused' && outcome.refusal === 'station in another outlet') {
        pending.current = null;
        setFailure(t.redeem.setupMoved);
        return;
      }
      if (outcome.outcome !== 'accepted') throw new Error(outcome.outcome);
      pending.current = null;
      onBound(bound);
    } catch (error) {
      setFailure(error instanceof Unanswered ? sayNoAnswer(error) : t.redeem.setupFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title={t.redeem.setupTitle} lead={t.redeem.setupLead}>
      <Form
        onSubmit={() => void submit()}
        submit={t.redeem.setupSubmit}
        busy={busy}
        busyLabel={t.redeem.settingUp}
        failure={failure}
        {...(onCancel !== undefined && {
          also: (
            <Button type="button" variant="secondary" disabled={busy} onClick={onCancel}>
              {t.redeem.setupCancel}
            </Button>
          ),
        })}
      >
        <SelectField
          label={t.redeem.outletLabel}
          error={problems.outlet}
          value={outletId}
          onChange={(event) => {
            pending.current = null;
            setOutletId(event.target.value);
          }}
        >
          {outletId === '' && (
            <option value="" disabled>
              {t.redeem.outletPick}
            </option>
          )}
          {setup.outlets.map((row) => (
            <option key={row.outletId} value={row.outletId}>
              {row.name}
            </option>
          ))}
        </SelectField>
        <TextField
          label={t.redeem.stationName}
          hint={t.redeem.stationNameHint}
          error={problems.name}
          maxLength={40}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
      </Form>
    </Section>
  );
}

function Scan({ busy, camera, onCamera, onPass }: { readonly busy: boolean; readonly camera: boolean; readonly onCamera: (on: boolean) => void; readonly onPass: (pass: string) => void }) {
  const [unavailable, setUnavailable] = useState(false);
  const [typed, setTyped] = useState('');

  const submit = () => {
    const pass = typed.trim();
    if (MEMBER_PASS_PATTERN.test(pass)) onPass(pass);
    setTyped('');
  };

  return (
    <Section title={t.redeem.scanTitle} lead={t.redeem.scanLead}>
      {camera && !unavailable && (
        <Camera
          onScan={(text) => {
            onPass(text.trim());
          }}
          onUnavailable={() => {
            setUnavailable(true);
          }}
        />
      )}
      {unavailable && <Notice tone="warning">{t.redeem.cameraUnavailable}</Notice>}
      {busy && <Loading label={t.redeem.finding} />}
      <Button
        variant={camera ? 'secondary' : 'primary'}
        wide
        onClick={() => {
          setUnavailable(false);
          onCamera(!camera);
        }}
      >
        {camera && !unavailable ? t.redeem.stopCamera : t.redeem.startCamera}
      </Button>
      <Form onSubmit={submit} submit={t.redeem.find} submitVariant="secondary" busy={busy}>
        <TextField
          label={t.redeem.passLabel}
          hint={t.redeem.passHint}
          value={typed}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          onChange={(event) => {
            setTyped(event.target.value);
          }}
        />
      </Form>
    </Section>
  );
}

function Member({
  groupId,
  format,
  at,
  found,
  onRefused,
  onFailed,
  onPicked,
  onUnbound,
  onRedeemed,
  onDone,
}: {
  readonly groupId: string;
  readonly format: MarketFormat;
  readonly at: AtStation;
  readonly found: Found;
  readonly onRefused: (text: string) => void;
  readonly onFailed: (text: string) => void;
  readonly onPicked: () => void;
  readonly onUnbound: () => void;
  readonly onRedeemed: (redeemed: Redeemed) => void;
  readonly onDone: (problem?: string) => void;
}) {
  const [chosen, setChosen] = useState<string | null>(found.vouchers.length === 1 ? (found.vouchers[0]?.voucherId ?? null) : null);
  /** Vouchers the cashier was just told are used, revoked or ended: no longer offered. */
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const pending = useRef<{
    readonly voucherId: string;
    readonly commandId: string;
  } | null>(null);
  const vouchers = found.vouchers.filter((row) => !gone.has(row.voucherId));
  const voucher = vouchers.find((row) => row.voucherId === chosen);

  const redeem = async () => {
    if (voucher === undefined || busy) return;
    if (pending.current?.voucherId !== voucher.voucherId)
      pending.current = {
        voucherId: voucher.voucherId,
        commandId: newCommandId(),
      };
    setBusy(true);
    try {
      const outcome = await command(
        groupId,
        'crm',
        'redeem-voucher',
        {
          identificationId: found.identificationId,
          voucherId: voucher.voucherId,
        },
        pending.current.commandId,
        at,
      );
      pending.current = null;
      if (outcome.outcome === 'accepted') {
        onRedeemed({
          voucher: `${summaryOf(voucher.terms, format)} · ${voucher.campaignName}`,
          at: format.time(new Date()),
        });
      } else if ((outcome.outcome === 'unauthenticated' && outcome.refusal === 'unknown station') || (outcome.outcome === 'refused' && outcome.refusal === 'not at a cashier station')) {
        onUnbound();
      } else if (outcome.outcome === 'refused' && outcome.refusal in t.redeem.refused) {
        const text = t.redeem.refused[outcome.refusal as Refusal];
        if (outcome.refusal === 'scan the member QR again' || outcome.refusal === 'one voucher per visit') onDone(text);
        else {
          if (outcome.refusal === 'already redeemed' || outcome.refusal === 'revoked' || outcome.refusal === 'expired') {
            setGone(new Set([...gone, voucher.voucherId]));
            setChosen(null);
          }
          onRefused(text);
        }
      } else if (outcome.outcome === 'unauthenticated' || outcome.outcome === 'not allowed') toSignIn();
      else onFailed(strings.common.offline);
    } catch (error) {
      onFailed(error instanceof Unanswered ? sayNoAnswer(error) : strings.common.unexpected);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title={t.redeem.memberTitle(found.who)}>
      {vouchers.length === 0 ? (
        <Text tone="lead">{t.redeem.noVouchers}</Text>
      ) : (
        <CardChoice
          legend={t.redeem.choose}
          value={chosen}
          onValue={(voucherId) => {
            setChosen(voucherId);
            onPicked();
          }}
          options={vouchers.map((row) => ({
            value: row.voucherId,
            card: <VoucherCard voucher={row} format={format} />,
          }))}
        />
      )}
      {vouchers.length > 0 && (
        <Button wide busy={busy} busyLabel={t.redeem.redeeming} disabled={voucher === undefined} onClick={() => void redeem()}>
          {t.redeem.redeem(voucher?.terms.foodOnly ?? null)}
        </Button>
      )}
      <Button
        variant="secondary"
        wide
        onClick={() => {
          onDone();
        }}
      >
        {t.redeem.nextCustomer}
      </Button>
    </Section>
  );
}
