// probe: E02
type Kind = 'a' | 'b';

export function label(kind: Kind): string {
  switch (kind) {
    case 'a':
      return 'A';
  }
  return '';
}
