import { CommandId, EventId, deriveCommandId, uuidV7, type IdMinter } from '@makan/contracts';

/**
 * The cloud's id minter (contracts `IdMinter`): UUIDv7 from the clock and
 * `crypto.getRandomValues`, so event and command ids sort by creation (ADR
 * 0012 D1). `derivedCommandId` is contracts' `deriveCommandId`, the one the
 * station derives with too, so a process manager re-run
 * after a crash issues the same command id and the executor replays instead
 * of deciding twice. A derived id is a valid command id but does not sort by
 * time; nothing orders by command id.
 */
export function idMinter(now: () => number = Date.now): IdMinter {
  const v7 = (): string => uuidV7(crypto.getRandomValues(new Uint8Array(16)), now());
  return {
    eventId: () => EventId.parse(v7()),
    commandId: () => CommandId.parse(v7()),
    derivedCommandId: deriveCommandId,
  };
}
