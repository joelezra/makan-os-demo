import { useEffect, useState } from 'react';
import { ORGANISATION, linkHostOf } from '../../organisation/domain/values.ts';
import { organisation } from './reads.ts';

/**
 * The host of the group's own domain its links and QR codes carry: the
 * earliest added one it still holds (organisation `hosts`, read by a
 * cashier or a manager), null when it holds none or it cannot be read, and
 * undefined until it is read, so what is printed can wait for it.
 */
export function useGroupHost(groupId: string): string | null | undefined {
  const [host, setHost] = useState<string | null>();
  useEffect(() => {
    setHost(undefined);
    void organisation.show(groupId, ORGANISATION.hosts).then(
      (answer) => {
        setHost(answer.outcome === 'rows' ? linkHostOf(answer.rows) : null);
      },
      () => {
        setHost(null);
      },
    );
  }, [groupId]);
  return host;
}
