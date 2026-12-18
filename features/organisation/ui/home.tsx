import { Screen, Section, Slot, strings, useStaffSession, type PageProps } from '@makan/command-center/kit';
import type { routes } from '../domain/values.ts';
import { t } from './strings.ts';

/** `/home` (routes.home), the staff home: what needs the signed-in staff member now, each line from the feature that knows it (the needs-attention slot). */
export default function HomePage({ groupId }: PageProps<typeof routes.home>) {
  const session = useStaffSession();
  const staff = session.state === 'signed in' ? session.staff : null;
  return (
    <Screen kind="office" title={strings.shell.home} staff={{ groupId, who: staff }}>
      <Section icon="attention" title={t.home.needsAttention} lead={t.home.lead}>
        {staff !== null && <Slot name="needs attention" props={{ staff, groupId }} label={t.home.needsAttention} empty={t.home.nothing} />}
      </Section>
    </Screen>
  );
}
