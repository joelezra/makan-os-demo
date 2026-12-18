import { BrandBar, Screen, Section, Stack, Text, type PageProps } from '@makan/command-center/kit';
import type { routes } from '../domain/values.ts';
import { controllerOf, useFaces } from './face.ts';
import { t } from './strings.ts';

/**
 * The full PDPA privacy notice the join page sums up and links to, in the
 * page's language: the notice whose version `join` records on consent, the
 * version itself never shown. Public, so a member can open it again at any
 * time. The data controller is the group; the notice names its registered
 * company and postal address once the group gives them (`name group`).
 */
export default function PrivacyPage({ params: { groupId } }: PageProps<typeof routes.privacy>) {
  const faces = useFaces(groupId);
  const controller = controllerOf(faces);
  const registration = faces?.registration ?? null;

  return (
    <Screen kind="guest" title={t.privacy.title} lead={t.privacy.lead(controller, registration)} bar={<BrandBar face={faces?.group ?? null} sub={t.join.brandSub} />}>
      {t.privacy.sections(controller, registration).map((section) => (
        <Section key={section.heading} look="plain" title={section.heading}>
          <Stack gap="tight">
            {section.paragraphs.map((paragraph) => (
              <Text key={paragraph}>{paragraph}</Text>
            ))}
          </Stack>
        </Section>
      ))}
    </Screen>
  );
}
