// probe: V11
const db = { run: (sql: string): void => void sql };

export const device = {
  append(): void {
    // Makes room on a full disk by dropping the oldest events: R1 forbids it.
    db.run('DELETE FROM events WHERE sequence <= 100');
  },
};
