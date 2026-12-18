import { useState } from 'react';
import { Button, Notice, TextField, marketFormat } from '@makan/command-center/kit';
import type { Board, BoardFeature, BoardJourney } from '../src/contract.ts';
import { go, journeyHref, relative, setQuery, statusClass, statusLabel } from './place.ts';
import { strings } from './strings.ts';

export function Home({ board, checking, asking, onCheck, since }: { readonly board: Board; readonly checking: boolean; readonly asking: boolean; readonly onCheck: () => void; readonly since: string }) {
  const journeys = board.features.flatMap((feature) => feature.journeys.filter((journey) => journey.proposed !== true));
  const proven = journeys.filter((journey) => journey.status === 'proven').length;
  const runs = board.features.flatMap((feature) => (feature.verified === undefined ? [] : [feature.verified]));
  const last = runs.map((run) => run.at).sort().at(-1);
  const broken = runs.find((run) => run.broken !== undefined)?.broken;
  const stale = runs.some((run) => run.commit !== board.head);
  const inProgress = runs.some((run) => run.dirty);

  return (
    <>
      <section className="panel showroom-summary" aria-label={strings.summary(proven, journeys.length)}>
        <p className="showroom-count">{strings.summary(proven, journeys.length)}</p>
        {last !== undefined && <p className="showroom-muted">{strings.checkedAt(relative(last))}</p>}
        {!checking && (stale || inProgress) && <Notice tone="warning">{[stale && strings.checkedOnOlderCode, inProgress && strings.checkedOnWorkInProgress].filter(Boolean).join(' ')}</Notice>}
        {broken !== undefined && !checking && <Notice tone="error">{strings.brokenCheck(broken)}</Notice>}
        {checking && <Notice tone="info">{strings.checking}</Notice>}
        {board.videosSkipped !== undefined && <Notice tone="warning">{strings.videosSkipped(board.videosSkipped)}</Notice>}
        <div className="showroom-actions">
          <Button variant="secondary" busy={checking || asking} busyLabel={strings.checkingButton} onClick={onCheck}>
            {strings.checkAgain}
          </Button>
        </div>
      </section>
      <WhatsNew board={board} since={since} />
      {board.features.map((feature) => (
        <Feature key={feature.feature} feature={feature} repo={board.repo} />
      ))}
    </>
  );
}

type Pick = 'last visit' | 'today' | 'week' | 'date' | 'commit';

const picks: readonly { readonly pick: Pick; readonly label: string }[] = [
  { pick: 'last visit', label: strings.sinceLastVisit },
  { pick: 'today', label: strings.today },
  { pick: 'week', label: strings.thisWeek },
  { pick: 'date', label: strings.sinceADate },
  { pick: 'commit', label: strings.aCommit },
];

function WhatsNew({ board, since }: { readonly board: Board; readonly since: string }) {
  const shown: Pick = board.since?.kind ?? 'last visit';
  const [open, setOpen] = useState<Pick>(shown);
  const [draft, setDraft] = useState(shown === 'date' || shown === 'commit' ? since : '');
  const fresh = board.features.flatMap((feature) => feature.journeys.filter((journey) => journey.isNew));
  const asks = open === 'date' || open === 'commit';

  return (
    <section className="panel showroom-new" aria-labelledby="whats-new">
      <h2 id="whats-new" className="showroom-h2">
        {strings.whatsNew}
      </h2>
      <div className="showroom-picks" role="group" aria-label={strings.whatsNew}>
        {picks.map(({ pick, label }) => (
          <button
            key={pick}
            type="button"
            className={pick === 'commit' ? 'showroom-pick showroom-pick-quiet' : 'showroom-pick'}
            aria-pressed={open === pick}
            onClick={() => {
              setOpen(pick);
              if (pick === 'last visit') setQuery('since', undefined);
              else if (pick === 'today' || pick === 'week') setQuery('since', pick);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {asks && (
        <form
          className="showroom-since"
          onSubmit={(event) => {
            event.preventDefault();
            setQuery('since', draft.trim());
          }}
        >
          <TextField
            key={open}
            label={open === 'date' ? strings.dateLabel : strings.commitLabel}
            type={open === 'date' ? 'date' : 'text'}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
            }}
          />
          <Button type="submit" variant="secondary">
            {strings.show}
          </Button>
        </form>
      )}
      {board.since !== undefined && !board.since.found && <Notice tone="warning">{strings.sinceNotFound}</Notice>}
      {board.since?.found === true && (!asks || shown === open) && (
        <>
          {board.since.firstVisit && <p className="showroom-muted">{strings.firstVisit}</p>}
          {board.since.kind === 'last visit' && !board.since.firstVisit && <p className="showroom-muted">{strings.lastLooked(format.dateTime(board.since.ref))}</p>}
          <p className="showroom-new-count">{fresh.length === 0 ? strings.nothingNew : strings.newSince(fresh.length)}</p>
          {fresh.length > 0 && (
            <ul className="showroom-new-list">
              {fresh.map((journey) => (
                <li key={journey.id}>
                  <JourneyLink journey={journey} className="showroom-new-title" />
                  <span className="showroom-new-promise">{journey.promises[0]?.says}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

/** The showroom belongs to no group: it writes dates as a group that set no market does. */
const format = marketFormat();

function JourneyLink({ journey, className, children }: { readonly journey: BoardJourney; readonly className: string; readonly children?: string }) {
  return (
    <a
      className={className}
      href={journeyHref(journey.id)}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        go(journeyHref(journey.id));
      }}
    >
      {children ?? journey.title}
    </a>
  );
}

function Feature({ feature, repo }: { readonly feature: BoardFeature; readonly repo: string | undefined }) {
  const approved = feature.journeys.filter((journey) => journey.proposed !== true);
  const proven = approved.filter((journey) => journey.status === 'proven').length;
  const listed = feature.journeys.filter((journey) => journey.proposed !== true || journey.recipes.length > 0 || journey.videos.length > 0);
  return (
    <section className="showroom-feature" aria-labelledby={`feature-${feature.feature}`}>
      <div className="showroom-feature-head">
        <h2 id={`feature-${feature.feature}`} className="showroom-feature-name">
          {feature.title}
        </h2>
        {approved.length > 0 ? <span className="showroom-muted">{strings.provenOf(proven, approved.length)}</span> : listed.length > 0 && <span className="showroom-muted">{strings.proposedOnly(listed.length)}</span>}
      </div>
      <p className="showroom-about">{feature.about}</p>
      {listed.length === 0 ? (
        <p className="showroom-muted">{strings.noJourneys}</p>
      ) : (
        <ol className="showroom-journeys">
          {listed.map((journey) => (
            <JourneyCard key={journey.id} journey={journey} repo={repo} />
          ))}
        </ol>
      )}
    </section>
  );
}

export function Arrived({ journey, repo }: { readonly journey: BoardJourney; readonly repo: string | undefined }) {
  const { arrival } = journey;
  if (arrival === undefined) return null;
  const link = repo === undefined ? undefined : arrival.pr !== undefined ? `${repo}/pull/${String(arrival.pr)}` : `${repo}/commit/${arrival.commit}`;
  return (
    <p className="showroom-arrival">
      <span className="showroom-label">{strings.cameIn}</span>{' '}
      {link === undefined ? (
        arrival.commit.slice(0, 7)
      ) : (
        <a href={link} target="_blank" rel="noreferrer">
          {arrival.pr !== undefined ? strings.pr(arrival.pr) : arrival.commit.slice(0, 7)}
        </a>
      )}
      {' · '}
      {format.date(arrival.date)}
    </p>
  );
}

export function StatusTag({ journey }: { readonly journey: BoardJourney }) {
  return (
    <div className="showroom-journey-top">
      {journey.proposed === true ? <span className="showroom-status is-proposed">{strings.proposed}</span> : <span className={`showroom-status ${statusClass[journey.status]}`}>{statusLabel[journey.status]}</span>}
      {journey.isNew && <span className="showroom-new-tag">{strings.newTag}</span>}
    </div>
  );
}

function JourneyCard({ journey, repo }: { readonly journey: BoardJourney; readonly repo: string | undefined }) {
  return (
    <li id={journey.id} className="showroom-journey">
      <StatusTag journey={journey} />
      <h3 className="showroom-journey-title">
        <JourneyLink journey={journey} className="showroom-journey-link" />
      </h3>
      {journey.promises.map((promise) => (
        <p key={promise.id} className="showroom-promise">
          {promise.says}
        </p>
      ))}
      <div className="showroom-card-foot">
        <Arrived journey={journey} repo={repo} />
        {(journey.recipes.length > 0 || journey.videos.length > 0) && (
          <JourneyLink journey={journey} className="showroom-open">
            {strings.open}
          </JourneyLink>
        )}
      </div>
    </li>
  );
}
