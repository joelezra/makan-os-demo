import { createContext, useContext, useEffect, useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { href, type ParamsOf, type RouteTable } from '@makan/contracts/client';
import { runsFeature, useStaffSession, type AsCrew, type SignedIn } from './api.ts';
import { ActionList, ActionRow, AllClear, Facts, NoteRow } from './blocks.tsx';
import { reportPageError } from './client-errors.ts';
import { Button, ButtonLink } from './controls.tsx';
import { navigate } from './router.ts';
import { strings } from './strings.ts';

/**
 * Page slots: a page holds a named place (`<Slot name="needs attention" />`)
 * and other features fill it, each with a section of its own (bindPages'
 * `sections`). The shell composes every feature's sections (composeRoutes),
 * so the page imports no feature that fills it, and a feature that is not
 * there leaves no hole.
 *
 * A section answers with typed lines and the kit draws them, so every line
 * of a slot looks the same whoever wrote it, the slot knows when every
 * section has answered (it says it is empty only then, never while one is
 * still reading or when one could not be read), and a line can be drawn as
 * well on a phone or a native app.
 *
 * The slots are declared here, in the kit, since a feature's pages import
 * only the kit and their own domain: this is where the page and the features
 * that fill it agree on a slot's name, the props its sections read with, and
 * the line they answer.
 */

/** Where a line takes someone: a staff page of the line's own feature, by its route's name and params; the kit spells the path. */
export type StaffLink<R extends RouteTable> = string extends keyof R
  ? { readonly route: string; readonly params?: Readonly<Record<string, string>> | undefined }
  : {
      readonly [K in keyof R & string]: R[K]['access'] extends 'staff' ? ([keyof ParamsOf<R[K]['path']>] extends [never] ? { readonly route: K; readonly params?: undefined } : { readonly route: K; readonly params: ParamsOf<R[K]['path']> }) : never;
    }[keyof R & string];

/**
 * A line of what needs someone: what (`title`, a few words: "3 gaps",
 * "Payment stopped"), a quieter line beside it, and where to act on it.
 * `kind` and `subject` say which
 * thing it is about ("gap", an outlet's id), so the kit gives it an id,
 * feature/kind/subject, that a phone or an agent can refer to and drop a
 * repeat by: the subject is an id, never a person's name or number.
 */
export interface AttentionLine<R extends RouteTable = RouteTable> {
  readonly kind: string;
  readonly subject: string;
  readonly title: string;
  readonly line: string;
  readonly action: { readonly label: string } & StaffLink<R>;
}

/** A line of a slip: what, and how much, written by the feature (in the market's way, marketFormat). */
export interface SlipLine {
  readonly label: string;
  readonly value: string;
}

/** A place an account of `role` may hold, offered by the feature that keeps it: an outlet for an outlet manager, a warehouse for a warehouse manager. */
export interface StaffPlaceLine {
  readonly role: SignedIn['role'];
  readonly placeId: string;
  readonly placeName: string;
}

/** The slots, their props and their lines; a line's links are typed by its feature's routes (`R`). */
export interface Slots<R extends RouteTable = RouteTable> {
  /** The staff home's list of what needs the signed-in staff member now. */
  readonly 'needs attention': { readonly props: { readonly staff: SignedIn; readonly groupId: string }; readonly line: AttentionLine<R> };
  /** The close of an outlet's business day: what each feature has to say on its slip. */
  readonly 'close slip': { readonly props: { readonly groupId: string; readonly outletId: string; readonly businessDay: string }; readonly line: SlipLine };
  /** The Staff page's pickers: the places each role holds, one section per feature that keeps them, its label the picker's ("Outlets"). */
  readonly 'staff places': { readonly props: { readonly groupId: string }; readonly line: StaffPlaceLine };
  /** The staff app's home on a crew member's phone, read as that crew member (`as`): what each feature has to tell them, as a slip's lines. No staff are signed in there, so every section shows. */
  readonly 'staff app': { readonly props: { readonly groupId: string; readonly as: AsCrew }; readonly line: SlipLine };
}

const SLOTS_READ_AS_CREW: ReadonlySet<SlotName> = new Set<SlotName>(['staff app']);

const sectionsShown = <S extends SlotName>(name: S, sections: readonly ComposedSection<S>[], staff: SignedIn | null): readonly ComposedSection<S>[] | null => {
  if (SLOTS_READ_AS_CREW.has(name)) return sections;
  return staff === null ? null : sections.filter((section) => runsFeature(staff, section.feature) && section.shows(staff));
};

export type SlotName = keyof Slots;
export type SlotProps<S extends SlotName> = Slots[S]['props'];
export type SlotLine<S extends SlotName, R extends RouteTable = RouteTable> = Slots<R>[S]['line'];

/**
 * A feature's section in one slot: whose it is (`feature`, its values
 * entry's name) and its words (`label`, "Stock", said when it could not be
 * read), where it sits among the others (`rank`), whom it shows to
 * (`shows`, from the session), and its lines, read with the slot's props
 * (none: it has nothing to say). A section that needs much code imports it
 * inside `lines`.
 */
export interface SectionDecl<S extends SlotName, R extends RouteTable = RouteTable> {
  readonly feature: string;
  readonly label: string;
  readonly rank: number;
  readonly shows?: (staff: SignedIn) => boolean;
  readonly lines: (props: SlotProps<S>) => Promise<readonly SlotLine<S, R>[]>;
}

/** A feature's sections: one per slot at most, their lines' links typed by its routes. */
export type SectionDecls<R extends RouteTable = RouteTable> = { readonly [S in SlotName]?: SectionDecl<S, R> };

/** A section as composed: whom it shows to (everyone, unless it says), and its feature's routes, which its lines link to. */
export interface ComposedSection<S extends SlotName> {
  readonly feature: string;
  readonly label: string;
  readonly rank: number;
  readonly shows: (staff: SignedIn) => boolean;
  readonly routes: RouteTable;
  readonly lines: SectionDecl<S>['lines'];
}

/** Every slot's sections, by rank. */
export type ComposedSlots = { readonly [S in SlotName]: readonly ComposedSection<S>[] };

const everyone = () => true;

/**
 * Gathers every feature's sections into their slots, by rank. Throws, at
 * app start, when two sections of a slot name one feature: a line's id is
 * its feature's, so the second section's lines would be dropped as shown.
 */
export function composeSlots(parts: readonly { readonly routes: RouteTable; readonly sections: SectionDecls }[]): ComposedSlots {
  const gather = <S extends SlotName>(name: S): readonly ComposedSection<S>[] => {
    const sections = parts
      .flatMap((part) => {
        const decl: SectionDecl<S> | undefined = part.sections[name];
        return decl === undefined ? [] : [{ feature: decl.feature, label: decl.label, rank: decl.rank, shows: decl.shows ?? everyone, routes: part.routes, lines: decl.lines }];
      })
      .sort((a, b) => a.rank - b.rank);
    const twice = sections.find((section, at) => sections.findIndex((other) => other.feature === section.feature) !== at);
    if (twice !== undefined) throw new Error(`the feature ${twice.feature} fills the ${name} slot twice: a slot holds one section of a feature`);
    return sections;
  };
  return { 'needs attention': gather('needs attention'), 'close slip': gather('close slip'), 'staff places': gather('staff places'), 'staff app': gather('staff app') };
}

const SlotsContext = createContext<ComposedSlots>(composeSlots([]));

/** The shell hands every feature's composed sections to every page under it. */
export function SlotsProvider({ slots, children }: { readonly slots: ComposedSlots; readonly children: ReactNode }) {
  return <SlotsContext.Provider value={slots}>{children}</SlotsContext.Provider>;
}

/** A move in place on a plain click (a new tab with a modifier key), as the sidebar's entries move. */
function follow(event: MouseEvent<HTMLAnchorElement>, to: string) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
  event.preventDefault();
  navigate(to);
}

/** A line as the slot draws it: an attention line with its page's path. */
interface Drawn {
  readonly 'needs attention': AttentionLine & { readonly to: string };
  readonly 'close slip': SlipLine;
  readonly 'staff places': StaffPlaceLine;
  readonly 'staff app': SlipLine;
}

/**
 * Readies a section's line to draw, as it is read: an attention line's path
 * is spelled from its feature's own routes, so a line linking to a route its
 * feature does not declare fails the section's read, never the drawing.
 */
const READY: { readonly [S in SlotName]: (section: ComposedSection<S>, line: SlotLine<S>) => Drawn[S] } = {
  'needs attention': (section, line) => {
    const route = section.routes[line.action.route];
    if (route === undefined) throw new Error(`a ${section.feature} line links to ${line.action.route}, a route ${section.feature} does not declare`);
    return { ...line, to: href(route, line.action.params ?? {}) };
  },
  'close slip': (_, line) => line,
  'staff places': (_, line) => line,
  'staff app': (_, line) => line,
};

/** One row of a slot, by id: a section's line, or the line saying a section could not be read, with the read again that its Try again starts. */
type Row<S extends SlotName> = { readonly id: string; readonly section: ComposedSection<S> } & ({ readonly line: Drawn[S] } | { readonly line: null; readonly retry: () => void; readonly retrying: boolean });

/** A line's id within its feature: an attention line's kind and subject, a slip line's place, so a slip never drops a line. */
const ID: { readonly [S in SlotName]: (line: Drawn[S], at: number) => string } = {
  'needs attention': (line) => `${line.kind}/${line.subject}`,
  'close slip': (_, at) => String(at),
  'staff places': (line) => `${line.role}/${line.placeId}`,
  'staff app': (_, at) => String(at),
};

/** Reads a section again; held while it reads, with no spinner, which would widen the column every row's action shares. */
function TryAgain({ row, variant }: { readonly row: { readonly retry: () => void; readonly retrying: boolean }; readonly variant: 'secondary' | 'quiet' }) {
  return (
    <Button
      type="button"
      variant={variant}
      disabled={row.retrying}
      onClick={() => {
        row.retry();
      }}
    >
      {strings.slots.tryAgain}
    </Button>
  );
}

/** How each slot draws its rows: what needs someone as one list whose rows line up, a slip as label and amount. */
const DRAW: { readonly [S in SlotName]: (rows: readonly Row<S>[], label: string) => ReactNode } = {
  'needs attention': (rows, label) => (
    <ActionList label={label}>
      {rows.map((row) => {
        if (row.line === null) return <NoteRow key={row.id} testId={row.id} words={strings.slots.couldNotRead(row.section.label)} action={<TryAgain row={row} variant="secondary" />} />;
        const { to } = row.line;
        return (
          <ActionRow
            key={row.id}
            testId={row.id}
            look="words"
            title={row.line.title}
            line={row.line.line}
            action={
              <ButtonLink
                variant="secondary"
                href={to}
                onClick={(event) => {
                  follow(event, to);
                }}
              >
                {row.line.action.label}
              </ButtonLink>
            }
          />
        );
      })}
    </ActionList>
  ),
  'close slip': (rows) => <Facts items={rows.map((row) => (row.line === null ? { id: row.id, label: strings.slots.couldNotRead(row.section.label), value: <TryAgain row={row} variant="quiet" /> } : { id: row.id, ...row.line }))} />,
  'staff app': (rows) => <Facts items={rows.map((row) => (row.line === null ? { id: row.id, label: strings.slots.couldNotRead(row.section.label), value: <TryAgain row={row} variant="quiet" /> } : { id: row.id, ...row.line }))} />,
  'staff places': (rows) => <Facts items={rows.map((row) => (row.line === null ? { id: row.id, label: strings.slots.couldNotRead(row.section.label), value: <TryAgain row={row} variant="quiet" /> } : { id: row.id, label: row.section.label, value: row.line.placeName }))} />,
};

/** What a section last answered: still reading its first answer, its lines, or that it could not be read. */
type Answer<S extends SlotName> = { readonly read: 'reading' } | { readonly read: 'failed' } | { readonly read: 'lines'; readonly lines: readonly Drawn[S][] };

/** Each shown section's answer, in rank order, and whether a read of it is on its way, for the sections and props it was asked with. */
interface Answers<S extends SlotName> {
  readonly asked: readonly ComposedSection<S>[];
  readonly props: string;
  readonly sections: readonly { readonly answer: Answer<S>; readonly pending: boolean }[];
  /** Reads the section at this place again. */
  readonly retry: (at: number) => void;
}

/** How often an open page reads its slots again, so a line clears by itself: a refresh of what is shown, not an owner's setting. */
const REREAD_MS = 60_000;

/** How long a section's read may take before the slot says it could not be read, so a read that never answers never holds its section, or Try again, forever. */
const DEADLINE_MS = 15_000;

/**
 * A place on a page that other features fill: the lines of every section
 * that shows to the signed-in staff member, by rank, read with `props`, and
 * drawn as the slot draws them (`label` names the list); nothing unless
 * staff are signed in, but on a crew member's phone (the `staff app`
 * slot), where every section shows and reads as the crew member. A section's lines appear as soon as it answers; one
 * that fails, or has not answered in 15 s, is reported and says, in its
 * place, that it could not be read, with a Try again. `empty` shows only once every section has answered with
 * nothing to say, so the page never says nothing needs you while one is
 * still reading or could not be read.
 *
 * The slot reads every section again each minute (not while the page is
 * hidden), when the window gets focus and when the page becomes visible,
 * keeping what it shows until the new answer comes, so an open page clears
 * by itself and never blanks.
 */
export function Slot<S extends SlotName>({ name, props, label, empty }: { readonly name: S; readonly props: SlotProps<S>; readonly label: string; readonly empty: string }) {
  const sections: ComposedSlots[S] = useContext(SlotsContext)[name];
  const session = useStaffSession();
  const staff = session.state === 'signed in' ? session.staff : null;
  const asked = useMemo(() => sectionsShown(name, sections, staff) ?? [], [name, sections, staff]);
  // The props as text: a page hands a new object on each draw, and the lines are read again only when what it says changes.
  const said = JSON.stringify(props);
  const [answers, setAnswers] = useState<Answers<S> | null>(null);

  useEffect(() => {
    let live = true;
    const read = JSON.parse(said) as SlotProps<S>;
    const reading = asked.map(() => false);
    const deadlines = new Set<ReturnType<typeof setTimeout>>();
    const note = (at: number, next: (before: Answers<S>['sections'][number]) => Answers<S>['sections'][number]) => {
      if (live) setAnswers((before) => (before === null || before.asked !== asked || before.props !== said ? before : { ...before, sections: before.sections.map((each, place) => (place === at ? next(each) : each)) }));
    };
    const readOne = (at: number) => {
      const section = asked[at];
      if (section === undefined || reading[at] === true) return;
      reading[at] = true;
      note(at, (before) => ({ ...before, pending: true }));
      let late: (error: Error) => void = () => undefined;
      const deadline = setTimeout(() => {
        late(new Error(`the ${section.feature} section of the ${name} slot did not answer in ${String(DEADLINE_MS / 1000)} s`));
      }, DEADLINE_MS);
      deadlines.add(deadline);
      const tooLate = new Promise<never>((_, fail) => {
        late = fail;
      });
      void Promise.race([Promise.resolve().then(() => section.lines(read)), tooLate])
        .then((lines) => lines.map((line) => READY[name](section, line)))
        .then(
          (lines): Answer<S> => ({ read: 'lines', lines }),
          (error: unknown): Answer<S> => {
            console.error('slot section failed', error);
            reportPageError(error, 'slot section');
            return { read: 'failed' };
          },
        )
        .then((answer) => {
          clearTimeout(deadline);
          deadlines.delete(deadline);
          reading[at] = false;
          note(at, () => ({ answer, pending: false }));
        });
    };
    const readAll = () => {
      asked.forEach((_, at) => {
        readOne(at);
      });
    };
    const readShown = () => {
      if (document.visibilityState !== 'hidden') readAll();
    };
    setAnswers({ asked, props: said, sections: asked.map(() => ({ answer: { read: 'reading' }, pending: false })), retry: readOne });
    readAll();
    const minute = setInterval(readShown, REREAD_MS);
    window.addEventListener('focus', readShown);
    document.addEventListener('visibilitychange', readShown);
    return () => {
      live = false;
      clearInterval(minute);
      deadlines.forEach(clearTimeout);
      window.removeEventListener('focus', readShown);
      document.removeEventListener('visibilitychange', readShown);
    };
  }, [asked, name, said]);

  const current = (staff === null && !SLOTS_READ_AS_CREW.has(name)) || answers === null || answers.asked !== asked || answers.props !== said ? null : answers;
  if (current === null) return null;
  const shown = new Set<string>();
  const rows = current.sections.flatMap(({ answer, pending }, at): Row<S>[] => {
    const section = asked[at];
    if (section === undefined || answer.read === 'reading') return [];
    if (answer.read === 'failed')
      return [
        {
          id: `${section.feature}/failed`,
          section,
          line: null,
          retry: () => {
            current.retry(at);
          },
          retrying: pending,
        },
      ];
    return answer.lines.flatMap((line, place) => {
      const id = `${section.feature}/${ID[name](line, place)}`;
      if (shown.has(id)) return [];
      shown.add(id);
      return [{ id, section, line }];
    });
  });
  if (rows.length > 0) return DRAW[name](rows, label);
  return current.sections.every(({ answer }) => answer.read === 'lines') ? <AllClear words={empty} /> : null;
}

/** What one section of a slot answered, for a page that uses the lines itself: its feature, its label, and its lines, or that it could not be read. */
export interface SectionLines<S extends SlotName> {
  readonly feature: string;
  readonly label: string;
  readonly lines: readonly SlotLine<S>[] | 'failed';
}

/**
 * The lines of every section of a slot that shows to the signed-in staff
 * member, by rank, read once with `props` (again when they change): null
 * while any section is still reading or no staff are signed in. A section
 * that fails, or has not answered in 15 s, is reported and answers 'failed',
 * so the page can say which could not be read.
 */
export function useSlotLines<S extends SlotName>(name: S, props: SlotProps<S>): readonly SectionLines<S>[] | null {
  const sections: ComposedSlots[S] = useContext(SlotsContext)[name];
  const session = useStaffSession();
  const staff = session.state === 'signed in' ? session.staff : null;
  const asked = useMemo(() => sectionsShown(name, sections, staff), [name, sections, staff]);
  const said = JSON.stringify(props);
  const [answer, setAnswer] = useState<{ readonly asked: readonly ComposedSection<S>[]; readonly said: string; readonly sections: readonly SectionLines<S>[] } | null>(null);

  useEffect(() => {
    if (asked === null) return;
    let live = true;
    const read = JSON.parse(said) as SlotProps<S>;
    const deadlines: ReturnType<typeof setTimeout>[] = [];
    const readOne = (section: ComposedSection<S>): Promise<SectionLines<S>> => {
      const tooLate = new Promise<never>((_, fail) => {
        deadlines.push(
          setTimeout(() => {
            fail(new Error(`the ${section.feature} section of the ${name} slot did not answer in ${String(DEADLINE_MS / 1000)} s`));
          }, DEADLINE_MS),
        );
      });
      return Promise.race([Promise.resolve().then(() => section.lines(read)), tooLate]).then(
        (lines) => ({ feature: section.feature, label: section.label, lines: lines.map((line) => READY[name](section, line) as SlotLine<S>) }),
        (error: unknown) => {
          console.error('slot section failed', error);
          reportPageError(error, 'slot section');
          return { feature: section.feature, label: section.label, lines: 'failed' as const };
        },
      );
    };
    void Promise.all(asked.map(readOne)).then((answered) => {
      deadlines.forEach(clearTimeout);
      if (live) setAnswer({ asked, said, sections: answered });
    });
    return () => {
      live = false;
      deadlines.forEach(clearTimeout);
    };
  }, [asked, name, said]);

  return answer === null || answer.asked !== asked || answer.said !== said ? null : answer.sections;
}
