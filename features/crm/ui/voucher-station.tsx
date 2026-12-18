import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { BrandBar, Button, Form, Notice, Unanswered, sayNoAnswer, QrCode, Screen, Section, SelectField, Stage, Text, TextField, canIssue, command, currentStaff, fieldProblem, newCommandId, newSecret, signOut, strings, toSignIn, type AtStation, type PageProps, type Problem, type WireOutcome, publicLink, rowsOf, SignedOut } from '@makan/command-center/kit';
import type { OutletRow, StationRow } from '../../organisation/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { CampaignRow } from '../domain/index.ts';
import { routes } from '../domain/values.ts';
import { freeSlug } from './slug.ts';
import { useFaces } from './face.ts';
import { t } from './strings.ts';
import { utmQuery } from './utm.ts';
import { crm, organisation } from './reads.ts';

/**
 * `/v/:groupId` (routes.voucherStation): a voucher station, the client's
 * voucher machine. A customer presses its one button: `make draw` through the
 * station (the `device` actor, no staff signed in) draws by its campaign's
 * rule, and the page shows the draw's single-use QR, the join page with the
 * draw (`?d=`) and the station as the source (`?s=`). When the cloud cannot
 * be reached the page says to ask staff rather than show a QR that might not
 * work. A signed-in manager sets the device up once (outlet, name, draw
 * campaign: `bind station` as a voucher station, then `set voucher station`);
 * the page then signs the manager out, so the device acts as the station
 * alone.
 */

const SHOWN_FOR_SECONDS = 60;

interface Bound {
  readonly stationId: string;
  readonly token: string;
}

const boundKey = (groupId: string) => `makan.voucher-station.${groupId}`;

function storedStation(groupId: string): Bound | null {
  try {
    const kept = JSON.parse(localStorage.getItem(boundKey(groupId)) ?? 'null') as Partial<Bound> | null;
    return typeof kept?.stationId === 'string' && typeof kept.token === 'string' ? { stationId: kept.stationId, token: kept.token } : null;
  } catch {
    return null;
  }
}

function keepStation(groupId: string, bound: Bound | null): void {
  try {
    if (bound === null) localStorage.removeItem(boundKey(groupId));
    else localStorage.setItem(boundKey(groupId), JSON.stringify(bound));
  } catch {
    return;
  }
}

type View = { readonly kind: 'ready' } | { readonly kind: 'drawing' } | { readonly kind: 'drawn'; readonly link: string } | { readonly kind: 'ask staff'; readonly why: string };

export default function VoucherStationPage({ params: { groupId } }: PageProps<typeof routes.voucherStation>) {
  const [bound, setBound] = useState<Bound | null>(() => storedStation(groupId));
  const faces = useFaces(groupId);

  const bar = <BrandBar face={faces?.group ?? null} sub={t.voucherStation.brandSub} />;
  return bound === null ? (
    <StationSetup
      groupId={groupId}
      bar={bar}
      onBound={(next) => {
        keepStation(groupId, next);
        setBound(next);
      }}
    />
  ) : (
    <Station
      groupId={groupId}
      bar={bar}
      bound={bound}
      onUnbound={() => {
        keepStation(groupId, null);
        setBound(null);
      }}
    />
  );
}

function Station({ groupId, bar, bound, onUnbound }: { readonly groupId: string; readonly bar: ReactNode; readonly bound: Bound; readonly onUnbound: () => void }) {
  const [screen, setScreen] = useState<View>({ kind: 'ready' });
  const [left, setLeft] = useState(SHOWN_FOR_SECONDS);
  const at: AtStation = { station: bound.token };

  useEffect(() => {
    if (screen.kind !== 'drawn') return;
    setLeft(SHOWN_FOR_SECONDS);
    const timer = setInterval(() => {
      setLeft((seconds) => {
        if (seconds <= 1) setScreen({ kind: 'ready' });
        return seconds - 1;
      });
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, [screen.kind]);

  const press = async () => {
    setScreen({ kind: 'drawing' });
    let outcome: WireOutcome;
    try {
      outcome = await command(groupId, 'crm', 'make-draw', {}, newCommandId(), at);
    } catch {
      setScreen({ kind: 'ask staff', why: t.voucherStation.offline });
      return;
    }
    if (outcome.outcome === 'accepted') {
      const { drawId } = outcome.events.find((event) => event.kind === 'draw made')?.payload as { drawId: string };
      setScreen({
        kind: 'drawn',
        link: publicLink(routes.join, { groupId }, { s: bound.stationId, d: drawId, ...utmQuery(bound.stationId, 'station') }),
      });
      return;
    }
    if (outcome.outcome === 'unauthenticated' || (outcome.outcome === 'refused' && outcome.refusal === 'not at a voucher station')) {
      onUnbound();
      return;
    }
    setScreen({
      kind: 'ask staff',
      why: outcome.outcome === 'refused' ? t.voucherStation.closed : t.voucherStation.offline,
    });
  };

  const title = screen.kind === 'drawn' ? t.voucherStation.scanTitle : screen.kind === 'ask staff' ? t.voucherStation.askStaffTitle : t.voucherStation.pressTitle;
  const lead = screen.kind === 'drawn' ? t.voucherStation.scanLead : screen.kind === 'ask staff' ? undefined : t.voucherStation.pressLead;
  return (
    <Screen kind="counter" title={title} {...(lead !== undefined && { lead })} bar={bar}>
      {(screen.kind === 'ready' || screen.kind === 'drawing') && (
        <Button main wide busy={screen.kind === 'drawing'} busyLabel={t.voucherStation.drawing} onClick={() => void press()}>
          {t.voucherStation.press}
        </Button>
      )}
      {screen.kind === 'drawn' && (
        <Stage>
          <QrCode value={screen.link} label={t.voucherStation.qrLabel} testId="draw-qr" px={260} />
          <Text tone="muted">{t.voucherStation.left(left)}</Text>
          <Button
            variant="secondary"
            onClick={() => {
              setScreen({ kind: 'ready' });
            }}
          >
            {t.voucherStation.done}
          </Button>
        </Stage>
      )}
      {screen.kind === 'ask staff' && (
        <>
          <Notice tone="error">{screen.why}</Notice>
          <Button
            variant="secondary"
            wide
            onClick={() => {
              setScreen({ kind: 'ready' });
            }}
          >
            {t.voucherStation.tryAgain}
          </Button>
        </>
      )}
    </Screen>
  );
}

interface Setup {
  readonly outlets: readonly OutletRow[];
  readonly stations: readonly StationRow[];
  readonly draws: readonly CampaignRow[];
}



function StationSetup({ groupId, bar, onBound }: { readonly groupId: string; readonly bar: ReactNode; readonly onBound: (bound: Bound) => void }) {
  const [setup, setSetup] = useState<Setup | 'signed out' | 'not a manager' | 'failed' | null>(null);
  const [outletId, setOutletId] = useState('');
  const [campaignId, setCampaignId] = useState('');
  const [name, setName] = useState('');
  const [problems, setProblems] = useState<{
    readonly outlet?: Problem;
    readonly campaign?: Problem;
    readonly name?: Problem;
  }>({});
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const pending = useRef<{
    readonly bind: string;
    readonly set: string;
    readonly bound: Bound;
    bindDone: boolean;
  } | null>(null);

  const load = useCallback(async () => {
    try {
      const who = await currentStaff();
      if (who === null) throw new SignedOut();
      if (!canIssue(who, ORGANISATION.feature, ORGANISATION.bindStation)) {
        setSetup('not a manager');
        return;
      }
      const [outlets, stations, campaigns] = await Promise.all([
        organisation.show(groupId, ORGANISATION.outlets, {
          limit: 500,
        }).then((o) => rowsOf(o)),
        organisation.show(groupId, ORGANISATION.stations, {
          limit: 500,
        }).then((o) => rowsOf(o)),
        crm.show(groupId, 'campaigns', { limit: 500 }).then((o) => rowsOf(o)),
      ]);
      const draws = campaigns.filter((row) => row.endedAt === null && row.campaign.distribution.kind === 'by draw');
      setSetup({ outlets, stations, draws });
      if (outlets.length === 1) setOutletId(outlets[0]?.outletId ?? '');
      if (draws.length === 1) setCampaignId(draws[0]?.campaignId ?? '');
    } catch (error) {
      setSetup(error instanceof SignedOut ? 'signed out' : 'failed');
    }
  }, [groupId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (setup === null) return null;
  if (setup === 'signed out' || setup === 'not a manager' || setup === 'failed') {
    return (
      <Screen kind="guest" title={t.voucherStation.unsetTitle} lead={setup === 'failed' ? strings.common.offline : t.voucherStation.unsetLead} bar={bar}>
        <Button
          wide
          onClick={() => {
            if (setup === 'failed') void load();
            else if (setup === 'not a manager') void signOut().then(toSignIn);
            else toSignIn();
          }}
        >
          {setup === 'failed' ? t.voucherStation.tryAgain : setup === 'not a manager' ? t.voucherStation.signInAsManager : t.voucherStation.signIn}
        </Button>
      </Screen>
    );
  }

  const submit = async () => {
    if (busy) return;
    const outlet = setup.outlets.find((row) => row.outletId === outletId);
    const found = {
      ...(outlet === undefined && {
        outlet: fieldProblem(t.redeem.outletMissing),
      }),
      ...(campaignId === '' && {
        campaign: fieldProblem(t.voucherStation.campaignMissing),
      }),
      ...(name.trim() === '' && {
        name: fieldProblem(t.voucherStation.nameMissing),
      }),
    };
    setProblems(found);
    if (outlet === undefined || campaignId === '' || name.trim() === '') return;
    const taken = new Set(setup.stations.map((row) => row.stationId));
    pending.current ??= {
      bind: newCommandId(),
      set: newCommandId(),
      bound: {
        stationId: freeSlug(`${outlet.name} ${name}`, taken, {
          max: 32,
          fallback: 'voucher',
        }).replace(/^(?=[^a-z])/, 's-'),
        token: newSecret(),
      },
      bindDone: false,
    };
    const ids = pending.current;
    setBusy(true);
    setFailure(undefined);
    try {
      if (!ids.bindDone) {
        const bindBody = {
          stationId: ids.bound.stationId,
          outletId,
          name: name.trim(),
          role: 'voucher',
          token: ids.bound.token,
        };
        const bind = await command(groupId, ORGANISATION.feature, ORGANISATION.bindStation, bindBody, ids.bind);
        if (bind.outcome !== 'accepted') throw new Error(bind.outcome);
        ids.bindDone = true;
      }
      const set = await command(groupId, 'crm', 'set-voucher-station', { stationId: ids.bound.stationId, campaignId }, ids.set);
      if (set.outcome !== 'accepted') throw new Error(set.outcome);
      pending.current = null;
      await signOut();
      onBound(ids.bound);
    } catch (error) {
      setFailure(error instanceof Unanswered ? sayNoAnswer(error) : t.voucherStation.setupFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen kind="guest" configures title={t.voucherStation.setupTitle} lead={t.voucherStation.setupLead} bar={bar}>
      <Section>
        <Form onSubmit={() => void submit()} submit={t.voucherStation.setupSubmit} busy={busy} busyLabel={t.redeem.settingUp} failure={failure}>
          {setup.draws.length === 0 && <Notice tone="warning">{t.voucherStation.noDraws}</Notice>}
          <SelectField
            label={t.redeem.outletLabel}
            error={problems.outlet}
            value={outletId}
            onChange={(event) => {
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
          <SelectField
            label={t.voucherStation.campaign}
            error={problems.campaign}
            value={campaignId}
            onChange={(event) => {
              setCampaignId(event.target.value);
            }}
          >
            {campaignId === '' && (
              <option value="" disabled>
                {t.voucherStation.campaignPick}
              </option>
            )}
            {setup.draws.map((row) => (
              <option key={row.campaignId} value={row.campaignId}>
                {row.campaign.name}
              </option>
            ))}
          </SelectField>
          <TextField
            label={t.voucherStation.name}
            hint={t.voucherStation.nameHint}
            error={problems.name}
            maxLength={40}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
        </Form>
      </Section>
    </Screen>
  );
}
