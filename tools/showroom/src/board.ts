import type { Arrival, Board, BoardJourney, FeatureCatalog, SinceKind, Status, VerifyRun, Video } from './contract.ts';

export interface Evidence {
  readonly head: string;
  readonly repo?: string;
  readonly dirty: boolean;
  readonly verified: ReadonlyMap<string, VerifyRun>;
  readonly arrivals: ReadonlyMap<string, Arrival>;
  readonly videos?: readonly Video[];
  readonly videosSkipped?: number;
  readonly checking: readonly string[];
  readonly tracing: boolean;
  readonly since?: { readonly ref: string; readonly found: boolean; readonly kind: SinceKind; readonly firstVisit: boolean; readonly isNew: (arrival: Arrival) => boolean };
}

export function board(catalogs: readonly FeatureCatalog[], evidence: Evidence): Board {
  const { since } = evidence;
  return {
    head: evidence.head,
    ...(evidence.repo !== undefined && { repo: evidence.repo }),
    dirty: evidence.dirty,
    ...(since !== undefined && { since: { ref: since.ref, found: since.found, kind: since.kind, firstVisit: since.firstVisit } }),
    checking: evidence.checking,
    tracing: evidence.tracing,
    ...(evidence.videosSkipped !== undefined && { videosSkipped: evidence.videosSkipped }),
    features: catalogs.map((catalog) => {
      const run = evidence.verified.get(catalog.feature);
      return {
        feature: catalog.feature,
        title: catalog.title,
        about: catalog.about,
        ...(run !== undefined && { verified: { commit: run.commit, dirty: run.dirty, at: run.at, ...(run.broken !== undefined && { broken: run.broken }) } }),
        journeys: catalog.journeys.map((journey): BoardJourney => {
          const recipes = journey.recipes.map((recipe): BoardJourney['recipes'][number] => {
            if (run === undefined) return recipe;
            const why = run.failed.find((failed) => failed.name === recipe.name)?.why;
            return { ...recipe, held: run.passed.includes(recipe.name), ...(why !== undefined && { why }) };
          });
          const status: Status = run === undefined || run.broken !== undefined ? 'not checked' : recipes.some((recipe) => recipe.held === true) ? 'proven' : 'not proven';
          const arrival = evidence.arrivals.get(journey.id);
          const videos = (evidence.videos ?? []).filter((video) => video.journey === journey.id);
          return {
            id: journey.id,
            title: journey.title,
            promises: journey.promises,
            recipes,
            status,
            ...(arrival !== undefined && { arrival }),
            videos,
            ...(journey.proposed === true && { proposed: true as const }),
            isNew: since !== undefined && since.found && journey.proposed !== true && status === 'proven' && arrival !== undefined && since.isNew(arrival),
          };
        }),
      };
    }),
  };
}
