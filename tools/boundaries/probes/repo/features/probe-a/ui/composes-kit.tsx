// probe: none
// A page that composes components and words only: E07 must not fire.
const Section = ({ children }: { readonly children: string }) => children;

export const Page = () => (
  <Section>
    Plain words, <strong>one strong word</strong>
  </Section>
);
