import { useCallback, useEffect, useState } from 'react';
import { Button, Chip, DetailFacts, DetailSection, DetailSheet, ExternalLink, FilterSelect, Form, Lines, Loading, MediaPreview, Mono, Notice, OneLine, Prose, RecordTable, Row, Screen, Select, Stack, Text, TextAreaField, TextField, Toolbar, command, currentStaff, marketFormat, mediaUrl, type MarketFormat, newCommandId, toSignIn, type PageProps, type SignedIn } from '@makan/command-center/kit';
import { marketOf } from '@makan/contracts/client';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { InboxRow, SwitchRow } from '../domain/index.ts';
import { DEFAULT_TOOLKIT_MODE, FEEDBACK_STATUSES, SETTABLE_STATUSES, TOOLKIT_MODES, type FeedbackStatus, type ToolkitMode, type routes } from '../domain/values.ts';
import { KIND_TONE, STATUS_TONE } from './mine.tsx';
import { t } from './strings.ts';
import { feedback, organisation } from './reads.ts';

/** `/feedback` (routes.inbox): what staff and testers sent, newest first; a sheet per item to read, move, answer and send to GitHub. `?item=` opens one (the GitHub issue links here). */
type Filter = FeedbackStatus | 'all';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function InboxPage({ groupId, query }: PageProps<typeof routes.inbox>) {
  const [staff, setStaff] = useState<SignedIn | null>(null);
  const [rows, setRows] = useState<readonly InboxRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [openId, setOpenId] = useState<string | null>(query.get('item'));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [format, setFormat] = useState<MarketFormat>(() => marketFormat());

  const load = useCallback(async () => {
    try {
      const [who, answer] = await Promise.all([currentStaff(), feedback.show(groupId, 'feedback-inbox', { limit: 200 })]);
      if (who === null) {
        toSignIn();
        return;
      }
      setStaff(who);
      if (answer.outcome !== 'rows') throw new Error(answer.outcome);
      setRows(answer.rows);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [groupId]);

  useEffect(() => {
    void load();
    void organisation.show(groupId, ORGANISATION.market)
      .then((answer) => {
        const row = answer.outcome === 'rows' ? answer.rows[0] : undefined;
        setFormat(marketFormat(marketOf(row?.market)));
      })
      .catch(() => undefined);
  }, [groupId, load]);

  const shown = (rows ?? []).filter((row) => filter === 'all' || row.status === filter);
  const open = rows?.find((row) => row.feedbackId === openId) ?? null;

  // Opening a new item marks it seen.
  useEffect(() => {
    if (open?.status !== 'new') return;
    void command(groupId, 'feedback', 'change-feedback-status', { feedbackId: open.feedbackId, status: 'seen' }, newCommandId()).then(() => load());
  }, [open?.feedbackId, open?.status, groupId, load]);

  // An issue asked for opens a moment later: read again until it settles.
  useEffect(() => {
    if (open?.github.state !== 'requested') return;
    const timer = setTimeout(() => void load(), 1500);
    return () => {
      clearTimeout(timer);
    };
  }, [open, load]);

  return (
    <Screen
      kind="office"
      wide
      configures
      title={t.inbox.title}
      lead={t.inbox.lead}
      staff={{ groupId, who: staff }}
      actions={
        <Button
          variant="secondary"
          onClick={() => {
            setSettingsOpen(true);
          }}
        >
          {t.inbox.settings}
        </Button>
      }
    >
      <Stack>
        <Toolbar>
          <FilterSelect<Filter>
            label={t.inbox.status}
            value={filter}
            onValue={setFilter}
            options={[{ value: 'all', label: t.inbox.allStatuses }, ...FEEDBACK_STATUSES.map((status) => ({ value: status, label: t.statuses[status] }))]}
          />
        </Toolbar>
        {failed && <Notice tone="error">{t.inbox.loadFailed}</Notice>}
        {rows === null && !failed && <Loading label={t.inbox.title} />}
        {rows !== null && shown.length === 0 && <Text tone="muted">{t.inbox.empty}</Text>}
        {shown.length > 0 && (
          <RecordTable
            rows={shown}
            keyOf={(row) => row.feedbackId}
            selected={openId}
            open={{
              label: (row) => t.inbox.open(row.description.slice(0, 60)),
              onOpen: (row) => {
                setOpenId(row.feedbackId);
              },
            }}
            columns={[
              {
                label: t.inbox.item,
                cell: (row) => (
                  <Row gap="tight">
                    <Chip tone={KIND_TONE[row.kind]}>{t.kinds[row.kind]}</Chip>
                    <OneLine>{row.description}</OneLine>
                  </Row>
                ),
              },
              { label: t.inbox.status, cell: (row) => <Chip tone={STATUS_TONE[row.status]}>{t.statuses[row.status]}</Chip> },
              { label: t.inbox.sent, cell: (row) => format.dateTime(row.givenAt) },
              { label: t.inbox.from, cell: (row) => t.inbox.roles[row.role] },
              { label: t.inbox.media, cell: (row) => (row.media.length === 0 ? t.inbox.none : row.media.map((medium) => t.inbox.slots[medium.slot]).join(', ')) },
            ]}
          />
        )}
      </Stack>

      <DetailSheet
        open={open !== null}
        onClose={() => {
          setOpenId(null);
        }}
        title={open === null ? '' : `${t.kinds[open.kind]}: ${open.description.split('\n')[0]?.slice(0, 60) ?? ''}`}
      >
        {open !== null && <Detail row={open} groupId={groupId} format={format} onChanged={() => void load()} />}
      </DetailSheet>

      <DetailSheet
        open={settingsOpen}
        onClose={() => {
          setSettingsOpen(false);
        }}
        title={t.inbox.settings}
      >
        {settingsOpen && staff !== null && <Settings groupId={groupId} staff={staff} />}
      </DetailSheet>
    </Screen>
  );
}

function Detail({ row, groupId, format, onChanged }: { readonly row: InboxRow; readonly groupId: string; readonly format: MarketFormat; readonly onChanged: () => void }) {
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState(false);
  const { context, github } = row;

  const run = async (name: string, body: unknown) => {
    setBusy(name);
    setProblem(false);
    try {
      const answer = await command(groupId, 'feedback', name, body, newCommandId());
      if (answer.outcome !== 'accepted') setProblem(true);
      onChanged();
      return answer.outcome === 'accepted';
    } catch {
      setProblem(true);
      return false;
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      {row.media.length > 0 && (
        <DetailSection title={t.inbox.media}>
          {row.media.map((medium) => (
            <MediaPreview key={medium.mediaId} kind={medium.slot === 'screenshot' ? 'image' : medium.slot === 'recording' ? 'video' : 'audio'} src={mediaUrl(groupId, 'feedback', medium.mediaId)} label={t.inbox.slots[medium.slot]} />
          ))}
        </DetailSection>
      )}
      <DetailSection title={t.inbox.description}>
        <Prose>{row.description}</Prose>
      </DetailSection>
      <DetailSection title={t.inbox.status} aside={<Chip tone={STATUS_TONE[row.status]}>{t.statuses[row.status]}</Chip>}>
        <Select
          label={t.inbox.moveTo}
          value=""
          disabled={busy !== null}
          onChange={(event) => {
            const status = event.target.value;
            if (status !== '') void run('change-feedback-status', { feedbackId: row.feedbackId, status });
          }}
        >
          <option value="">{t.inbox.moveTo}</option>
          {SETTABLE_STATUSES.filter((status) => status !== row.status).map((status) => (
            <option key={status} value={status}>
              {t.statuses[status]}
            </option>
          ))}
        </Select>
      </DetailSection>
      <DetailSection title={t.inbox.github}>
        {github.state === 'opened' && <ExternalLink href={github.url}>{t.inbox.githubOpened(github.number)}</ExternalLink>}
        {github.state === 'requested' && <Text tone="muted">{t.inbox.githubAsked}</Text>}
        {github.state === 'not opened' && <Notice tone="warning">{t.inbox.githubNotOpened(t.inbox.githubReasons[github.reason])}</Notice>}
        {(github.state === 'none' || github.state === 'not opened') && (
          <Row>
            <Button variant="secondary" busy={busy === 'send-feedback-to-github'} onClick={() => void run('send-feedback-to-github', { feedbackId: row.feedbackId })}>
              {github.state === 'none' ? t.inbox.githubSend : t.inbox.githubAgain}
            </Button>
          </Row>
        )}
      </DetailSection>
      <DetailSection title={t.inbox.replies}>
        {row.replies.length === 0 ? <Text tone="muted">{t.inbox.noReplies}</Text> : <Lines boxed items={row.replies.map((answer) => ({ key: answer.at, lead: format.dateTime(answer.at), text: answer.reply }))} />}
        <Form
          label={t.inbox.reply}
          submit={t.inbox.replySend}
          submitVariant="secondary"
          busy={busy === 'reply-to-feedback'}
          onSubmit={() => {
            if (reply.trim() === '') return;
            void run('reply-to-feedback', { feedbackId: row.feedbackId, reply: reply.trim() }).then((sent) => {
              if (sent) setReply('');
            });
          }}
        >
          <TextAreaField
            label={t.inbox.reply}
            rows={2}
            value={reply}
            onChange={(event) => {
              setReply(event.target.value);
            }}
          />
        </Form>
        {problem && <Notice tone="error">{t.inbox.failed}</Notice>}
      </DetailSection>
      <DetailSection title={t.inbox.where}>
        <DetailFacts
          items={[
            { label: t.inbox.path, value: <Mono>{context.path}</Mono> },
            { label: t.inbox.version, value: `${context.appVersion} (${context.environment})` },
            { label: t.inbox.browser, value: context.device.browser },
            { label: t.inbox.viewport, value: `${String(context.device.width)} x ${String(context.device.height)} @${String(context.device.pixelRatio)}x${context.device.touch ? `, ${t.inbox.touch}` : ''}` },
            { label: t.inbox.language, value: context.language },
            { label: t.inbox.market, value: context.market ?? t.inbox.none },
            { label: t.inbox.clock, value: context.at.replace('T', ' ') },
            { label: t.inbox.from, value: `${t.inbox.roles[row.role]}, ${row.by.slice(-8)}` },
          ]}
        />
      </DetailSection>
      <DetailSection title={t.inbox.steps}>
        {context.steps.length === 0 ? (
          <Text tone="muted">{t.inbox.noSteps}</Text>
        ) : (
          <Lines ordered mono items={context.steps.map((step, at) => ({ key: String(at), lead: step.at.slice(11, 19), text: `${step.kind} ${step.role === null ? '' : `${step.role} `}${step.label}` }))} />
        )}
      </DetailSection>
      <DetailSection title={t.inbox.problems}>
        {context.problems.length === 0 ? (
          <Text tone="muted">{t.inbox.noProblems}</Text>
        ) : (
          <Lines mono items={context.problems.map((problem, at) => ({ key: String(at), lead: problem.at.slice(11, 19), text: `${problem.kind}${problem.status === null ? '' : ` ${String(problem.status)}`} ${problem.text}` }))} />
        )}
      </DetailSection>
    </>
  );
}

function Settings({ groupId, staff }: { readonly groupId: string; readonly staff: SignedIn }) {
  const [row, setRow] = useState<SwitchRow | null>(null);
  const [staffId, setStaffId] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'saved' | 'failed'>('idle');

  const load = useCallback(async () => {
    const answer = await feedback.show(groupId, 'feedback-switch');
    setRow(answer.outcome === 'rows' ? (answer.rows[0] ?? { mode: DEFAULT_TOOLKIT_MODE, testers: [] }) : { mode: DEFAULT_TOOLKIT_MODE, testers: [] });
  }, [groupId]);
  useEffect(() => {
    void load();
  }, [load]);

  const run = async (name: string, body: unknown) => {
    setState('busy');
    const answer = await command(groupId, 'feedback', name, body, newCommandId()).catch(() => null);
    setState(answer?.outcome === 'accepted' ? 'saved' : 'failed');
    await load();
  };

  if (row === null) return <Loading label={t.inbox.settings} />;
  const testers: readonly string[] = row.testers;
  return (
    <>
      <DetailSection title={t.inbox.mode}>
        <Text tone="muted">{t.inbox.settingsLead}</Text>
        <Select
          label={t.inbox.mode}
          value={row.mode}
          disabled={state === 'busy'}
          onChange={(event) => {
            void run('set-feedback-toolkit', { mode: event.target.value as ToolkitMode });
          }}
        >
          {TOOLKIT_MODES.map((mode) => (
            <option key={mode} value={mode}>
              {t.inbox.modes[mode]}
            </option>
          ))}
        </Select>
      </DetailSection>
      <DetailSection title={t.inbox.testers}>
        <Text tone="muted">{t.inbox.testersLead}</Text>
        {testers.length === 0 ? (
          <Text tone="muted">{t.inbox.noTesters}</Text>
        ) : (
          testers.map((id) => (
            <Row key={id} gap="tight" justify="between">
              <Row gap="tight">
                <Mono>{id}</Mono>
                {id === staff.staffId && <Chip tone="brand">{t.inbox.you}</Chip>}
              </Row>
              <Button variant="quiet" disabled={state === 'busy'} onClick={() => void run('remove-feedback-tester', { staffId: id })}>
                {t.inbox.remove}
              </Button>
            </Row>
          ))
        )}
        {!testers.includes(staff.staffId) && (
          <Row>
            <Button variant="secondary" disabled={state === 'busy'} onClick={() => void run('add-feedback-tester', { staffId: staff.staffId })}>
              {t.inbox.addMe}
            </Button>
          </Row>
        )}
        <Form
          label={t.inbox.addById}
          submit={t.inbox.add}
          submitVariant="secondary"
          busy={state === 'busy'}
          onSubmit={() => {
            if (!UUID.test(staffId.trim())) return;
            void run('add-feedback-tester', { staffId: staffId.trim() }).then(() => {
              setStaffId('');
            });
          }}
        >
          <TextField
            label={t.inbox.addById}
            hint={t.inbox.staffId}
            value={staffId}
            onChange={(event) => {
              setStaffId(event.target.value);
            }}
          />
        </Form>
        {state === 'saved' && <Text tone="muted">{t.inbox.saved}</Text>}
        {state === 'failed' && <Notice tone="error">{t.inbox.failed}</Notice>}
      </DetailSection>
    </>
  );
}
