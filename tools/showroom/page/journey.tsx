import { useEffect, useId, useState } from 'react';
import { Button, Notice } from '@makan/command-center/kit';
import type { Board, BoardJourney, Run, Step, Video } from '../src/contract.ts';
import { fetchRun, screenshotUrl, startRun, videoUrl } from './api.ts';
import { Arrived } from './home.tsx';
import { changedCount, initialValues, Settings, type Values } from './inputs.tsx';
import { BASE, go, relative, setQuery, statusClass, statusLabel } from './place.ts';
import { strings } from './strings.ts';

const POLL_MS = 600;

export function JourneyPage({ board, id, runId }: { readonly board: Board; readonly id: string; readonly runId: string | undefined }) {
  const journey = board.features.flatMap((feature) => feature.journeys).find((candidate) => candidate.id === id);
  return (
    <>
      <a
        className="showroom-back"
        href={BASE}
        onClick={(event) => {
          event.preventDefault();
          go(`${BASE}${location.search.replace(/[?&]run=[^&]*/, '')}`);
        }}
      >
        {strings.allJourneys}
      </a>
      {journey === undefined ? <Notice tone="warning">{strings.noSuchJourney}</Notice> : <Journey key={journey.id} journey={journey} repo={board.repo} runId={runId} />}
    </>
  );
}

function Journey({ journey, repo, runId }: { readonly journey: BoardJourney; readonly repo: string | undefined; readonly runId: string | undefined }) {
  const [recipeName, setRecipeName] = useState(journey.recipes[0]?.name);
  const recipe = journey.recipes.find((candidate) => candidate.name === recipeName);
  const [values, setValues] = useState<Values>(() => initialValues(recipe?.inputs ?? []));
  const [run, setRun] = useState<Run>();
  const [failed, setFailed] = useState(false);
  const running = runId !== undefined && run?.result === undefined;

  useEffect(() => {
    if (runId === undefined) {
      setRun(undefined);
      return;
    }
    let stopped = false;
    let first = true;
    const poll = async () => {
      try {
        const next = await fetchRun(runId);
        if (stopped) return;
        if (first) {
          first = false;
          setRecipeName(next.request.recipe);
          setValues(Object.fromEntries(Object.entries(next.request.inputs).map(([file, text]) => [file, JSON.parse(text) as unknown])));
        }
        setRun(next);
        setFailed(false);
        if (next.result === undefined) setTimeout(() => void poll(), POLL_MS);
      } catch {
        if (!stopped) setFailed(true);
      }
    };
    void poll();
    return () => {
      stopped = true;
    };
  }, [runId]);

  if (recipe === undefined) {
    return (
      <article className="showroom-journey-page">
        <JourneyHead journey={journey} repo={repo} run={undefined} />
        <p className="showroom-muted">{journey.videos.length > 0 ? strings.noRecipeYet : strings.noRecipe}</p>
        <Videos journey={journey} />
      </article>
    );
  }

  const changed = changedCount(recipe.inputs, values);
  const shown = run?.request.recipe === recipe.name ? run : undefined;
  const start = async () => {
    try {
      const inputs = Object.fromEntries(Object.entries(values).map(([file, value]) => [file, JSON.stringify(value)]));
      setRun(undefined);
      setQuery('run', await startRun({ journey: journey.id, recipe: recipe.name, inputs }));
    } catch {
      setFailed(true);
    }
  };

  return (
    <article className="showroom-journey-page">
      <JourneyHead journey={journey} repo={repo} run={shown} />
      {journey.recipes.length > 1 && (
        <div className="showroom-picks" role="group" aria-label={strings.provedBy}>
          {journey.recipes.map((candidate) => (
            <button
              key={candidate.name}
              type="button"
              className="showroom-pick"
              aria-pressed={candidate.name === recipe.name}
              onClick={() => {
                setRecipeName(candidate.name);
                setValues(initialValues(candidate.inputs));
                setQuery('run', undefined);
              }}
            >
              {candidate.name}
            </button>
          ))}
        </div>
      )}
      <p className="showroom-about-recipe">{recipe.about}</p>

      <Picture source={recipe.diagram} />

      <Videos journey={journey} />

      {recipe.inputs.some((input) => input.fields.length > 0) && (
        <details className="panel showroom-settings-panel" open={changed > 0}>
          <summary>
            <span className="showroom-h2">{strings.settings}</span>
            {changed > 0 && <span className="showroom-changed">{strings.changed(changed)}</span>}
          </summary>
          <p className="showroom-muted">{strings.settingsLead}</p>
          <Settings inputs={recipe.inputs} values={values} onChange={setValues} disabled={running} />
          {changed > 0 && (
            <button
              type="button"
              className="showroom-text-button"
              onClick={() => {
                setValues(initialValues(recipe.inputs));
              }}
            >
              {strings.reset}
            </button>
          )}
        </details>
      )}

      <div className="showroom-run-bar">
        <Button busy={running} busyLabel={strings.running} onClick={() => void start()}>
          {shown?.result === undefined ? strings.run : strings.runAgain}
        </Button>
        <p className="showroom-muted">{strings.runLead}</p>
      </div>
      {failed && <Notice tone="error">{strings.offline}</Notice>}
      {shown?.result !== undefined && <Verdict run={shown} />}

      <section aria-labelledby="what-happens">
        <h2 id="what-happens" className="showroom-h2">
          {strings.whatHappens}
        </h2>
        <ol className="showroom-steps">
          {recipe.setup > 0 && <Setup steps={recipe.steps.slice(0, recipe.setup)} run={shown} running={running} />}
          {recipe.steps.slice(recipe.setup).map((step, i) => (
            <StepRow key={i} n={recipe.setup + i + 1} step={step} run={shown} running={running} />
          ))}
        </ol>
      </section>
    </article>
  );
}

function Videos({ journey }: { readonly journey: BoardJourney }) {
  if (journey.videos.length === 0) return null;
  const order: readonly Video['surface'][] = ['browser', 'station'];
  const videos = [...journey.videos].sort((a, b) => order.indexOf(a.surface) - order.indexOf(b.surface) || a.title.localeCompare(b.title));
  return (
    <section className="panel showroom-video" aria-labelledby="watch">
      <h2 id="watch" className="showroom-h2">
        {journey.proposed === true ? strings.watchProposed : strings.watch}
      </h2>
      {videos.map((video) => (
        <figure key={video.file} className="showroom-video-one">
          <figcaption className="showroom-video-surface">{strings.where(video.surface, video.screen)}</figcaption>
          <video controls preload="metadata" src={`${videoUrl(video.file)}#t=0.5`} />
          <p className="showroom-muted">{strings.recordedBy(video.surface, video.screen, video.title, relative(video.at))}</p>
          {video.changed === true && <p className="showroom-muted">{strings.testChanged}</p>}
        </figure>
      ))}
    </section>
  );
}

function JourneyHead({ journey, repo, run }: { readonly journey: BoardJourney; readonly repo: string | undefined; readonly run: Run | undefined }) {
  return (
    <header className="showroom-journey-head">
      <div className="showroom-journey-top">
        {journey.proposed === true ? <span className="showroom-status is-proposed">{strings.proposed}</span> : <span className={`showroom-status ${statusClass[journey.status]}`}>{journey.status === 'proven' ? strings.provenAsWritten : statusLabel[journey.status]}</span>}
        {run?.result !== undefined && <span className={`showroom-status ${run.result.verdict === 'PASS' ? 'is-proven' : 'is-not-proven'}`}>{run.result.verdict === 'PASS' ? strings.thisRunHeld : strings.thisRunFailed}</span>}
      </div>
      <h1 className="title">{journey.title}</h1>
      {journey.proposed === true && <p className="showroom-muted">{strings.proposedLead}</p>}
      {journey.promises.map((promise) => (
        <p key={promise.id} className="showroom-promise">
          {promise.says}
        </p>
      ))}
      <Arrived journey={journey} repo={repo} />
    </header>
  );
}

function Picture({ source }: { readonly source: string }) {
  const [svg, setSvg] = useState<string>();
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  useEffect(() => {
    let stopped = false;
    void import('mermaid').then(async ({ default: mermaid }) => {
      mermaid.initialize({ startOnLoad: false, theme: 'base', securityLevel: 'strict', fontFamily: 'system-ui, -apple-system, sans-serif', themeVariables: { fontSize: '16px', primaryColor: '#ffffff', primaryBorderColor: '#c9c0b5', primaryTextColor: '#1d1916', noteBkgColor: '#ecf6f0', noteTextColor: '#1d5a3a', noteBorderColor: '#cfe6d8', actorBkg: '#ffffff', actorBorder: '#c9c0b5', signalColor: '#5a514b', signalTextColor: '#1d1916' }, sequence: { useMaxWidth: true, mirrorActors: false, messageFontSize: 15, noteFontSize: 14, actorFontSize: 15, wrap: true, width: 180 } });
      const { svg: drawn } = await mermaid.render(`picture${id}`, source);
      if (!stopped) setSvg(drawn);
    });
    return () => {
      stopped = true;
    };
  }, [source, id]);
  return (
    <details className="panel showroom-picture" open>
      <summary>
        <span className="showroom-h2">{strings.picture}</span>
      </summary>
      {svg === undefined ? <p className="showroom-muted">{strings.loading}</p> : <div className="showroom-picture-svg" dangerouslySetInnerHTML={{ __html: svg }} />}
    </details>
  );
}

function Verdict({ run }: { readonly run: Run }) {
  const result = run.result;
  if (result === undefined) return null;
  const failing = run.steps.find((step) => !step.held)?.n;
  const message = result.verdict === 'PASS' ? strings.held : result.verdict === 'FAIL' ? strings.failed(failing ?? run.steps.length) : strings.errored;
  const before = run.before;
  const changed = before !== undefined && !before.same && before.commit !== undefined && run.commit !== undefined && before.commit !== run.commit;
  const again = before === undefined ? '' : ` ${before.same ? strings.sameAs(relative(before.startedAt)) : changed ? strings.codeChanged(relative(before.startedAt), (before.commit ?? '').slice(0, 7), (run.commit ?? '').slice(0, 7)) : strings.differentFrom(relative(before.startedAt))}`;
  return <Notice tone={result.verdict === 'PASS' ? 'info' : 'error'}>{`${message}${again}`}</Notice>;
}

function Shot({ src, alt, phone }: { readonly src: string; readonly alt: string; readonly phone: boolean }) {
  const [big, setBig] = useState(false);
  useEffect(() => {
    if (!big) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setBig(false);
    };
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('keydown', close);
    };
  }, [big]);
  return (
    <figure className={phone ? 'showroom-shot is-phone' : 'showroom-shot'}>
      <button
        type="button"
        className="showroom-shot-open"
        aria-label={strings.enlarge}
        onClick={() => {
          setBig(true);
        }}
      >
        <img src={src} alt={alt} />
      </button>
      <figcaption>
        <button
          type="button"
          className="showroom-text-button"
          onClick={() => {
            setBig(true);
          }}
        >
          {strings.enlarge}
        </button>
      </figcaption>
      {big && (
        <div
          className="showroom-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={alt}
          onClick={() => {
            setBig(false);
          }}
        >
          <img src={src} alt={alt} />
          <button type="button" className="showroom-lightbox-close">
            {strings.close}
          </button>
        </div>
      )}
    </figure>
  );
}

const stoppedAt = (run: Run | undefined) => (run?.result === undefined ? undefined : run.steps.find((step) => !step.held)?.n);

function Setup({ steps, run, running }: { readonly steps: readonly Step[]; readonly run: Run | undefined; readonly running: boolean }) {
  const ran = run?.steps.filter((step) => step.n <= steps.length) ?? [];
  const done = ran.length === steps.length && ran.every((step) => step.held);
  const broken = ran.some((step) => !step.held);
  return (
    <li className={`showroom-step showroom-setup ${done ? 'is-held' : broken ? 'is-failed' : ''}`}>
      <span className="showroom-step-n" aria-hidden="true">
        {done ? '✓' : steps.length === 1 ? '1' : `1-${String(steps.length)}`}
      </span>
      <details className="showroom-step-body" open={broken}>
        <summary className="showroom-step-does">
          <strong>{strings.settingUp(steps.length)}</strong>
          {done && <span className="showroom-muted"> {strings.allDone}</span>}
        </summary>
        <ol className="showroom-steps showroom-setup-steps">
          {steps.map((step, i) => (
            <StepRow key={i} n={i + 1} step={step} run={run} running={running} />
          ))}
        </ol>
      </details>
    </li>
  );
}

function StepRow({ n, step, run, running }: { readonly n: number; readonly step: Step; readonly run: Run | undefined; readonly running: boolean }) {
  const ran = run?.steps.find((candidate) => candidate.n === n);
  const stop = stoppedAt(run);
  const notRun = ran === undefined && stop !== undefined && n > stop;
  const next = running && ran === undefined && (run?.steps.length ?? 0) + 1 === n;
  const state = notRun ? 'is-not-run' : ran === undefined ? (next ? 'is-running' : '') : ran.held ? 'is-held' : 'is-failed';
  const missing = ran === undefined || ran.held ? [] : step.promises.filter((promise) => !promise.startsWith('Refused') && !ran.recorded.includes(promise));
  return (
    <li className={`showroom-step ${state}`} aria-busy={next || undefined}>
      <span className="showroom-step-n" aria-hidden="true">
        {n}
      </span>
      <div className="showroom-step-body">
        <p className="showroom-step-does">
          <strong>{step.who}</strong> {step.does}
        </p>
        {ran === undefined && !notRun && step.promises.length > 0 && (
          <p className="showroom-step-promise">
            <span className="showroom-should">{strings.mustShow}</span> {step.promises.join('; ')}
          </p>
        )}
        {notRun && <p className="showroom-muted">{strings.notRun(stop)}</p>}
        {ran !== undefined && (
          <div className="showroom-step-ran">
            {ran.recorded.length > 0 && (
              <ul className="showroom-recorded" aria-label={strings.recorded}>
                {ran.recorded.map((sentence, i) => (
                  <li key={i} className={step.promises.includes(sentence) ? 'is-promised' : undefined}>
                    {sentence}
                  </li>
                ))}
              </ul>
            )}
            {missing.length > 0 && (
              <ul className="showroom-missing" aria-label={strings.missing}>
                {missing.map((promise) => (
                  <li key={promise}>{strings.didNotHappen(promise)}</li>
                ))}
              </ul>
            )}
            {ran.refused !== undefined && <p className="showroom-refused">{strings.refused(ran.refused)}</p>}
            {ran.shown !== undefined && step.one !== undefined && step.screen !== undefined && <p className="showroom-muted">{strings.shown(ran.shown, step.one, step.many)}</p>}
            {!ran.held && <p className="showroom-step-failed">{strings.stepFailed}</p>}
            {ran.detail !== undefined && (
              <details className="showroom-detail">
                <summary>{strings.detail}</summary>
                <p>{ran.detail}</p>
              </details>
            )}
            {ran.message !== undefined && (
              <div className="showroom-message">
                <span className="showroom-message-to">{strings.messageTo(ran.message.channel, ran.message.to)}</span>
                <span className="showroom-message-text">{strings.messageText(ran.message.text)}</span>
              </div>
            )}
            {ran.screenshot !== undefined && run !== undefined && <Shot src={screenshotUrl(run.id, ran.screenshot)} alt={strings.screen(n)} phone={step.phone === true} />}
          </div>
        )}
      </div>
    </li>
  );
}
