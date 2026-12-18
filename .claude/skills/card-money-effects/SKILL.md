---
name: card-money-effects
description: Bounded model check of the kiosk's card money path, run on the real station code. Use when a change touches the station effects runtime (packages/station/src/runtime/effects.ts, executor.ts keepDay or its queue, boot.ts effects wiring), the card charge, card void, hear a late answer or hear a late void effects, the tender decider's rail-answer, resolve, abandon or void commands, the payment follow-ups reactions, or the card terminal or station event store emulators.
---

# Card money effects

The check boots the real station (`bootStation`) on the real emulators, once per schedule, and tries every order of the steps that race on the card path within stated bounds. The harness owns the clock (the station's and its event store's), the timers, the terminal's answers, the power and the disk, each through a hook `StationStart` already takes. Everything else is the real code: effects.ts, the executor, and the bill-and-receipt deciders, effects, reactions and projections. When a schedule breaks a property, that schedule broke the code.

## Properties

The oracles read the station's stream and kept rows, and a ghost ledger of what the terminal really did (the harness's call log and the emulator's own state), which no station code sees.

- **M1.** Every approval the terminal made ends in a bill issued, or a void sent or owed. No attempt stays in flight once the station is quiet. An approval the station never heard may end parked or abandoned for the manager (payments 11.8). Harm if broken: the diner pays and nothing bills or returns it.
- **M2 once.** No sale and no void for one attempt reaches the terminal twice. A charge the adapter's in-memory guard refuses counts as a sale when an earlier incarnation sent the first, because the X990's `charged` map does not survive a restart. Harm: a double charge (the GHL terminal has no idempotency key).
- **M2 one at a time.** No sale or void reaches the terminal while it may still be on another. The bound comes from the effect that made the call: free at a definite answer, `holdAfterNoAnswerMs` after an unresolved one (or sooner, once the late answer came: the bank released the sale, or `hearVoid` heard the void done), and `timeoutMs + holdAfterNoAnswerMs` from the call when it never answered. Harm: the next diner taps a card while the terminal is still on the last call.
- **Restart parks only a sent sale.** A restart parks a sale as `station restarted` only if that sale reached the terminal. Harm: a sale that never went out parks and holds the terminal.

## Does my change touch it

Run `git diff --stat <sync commit>..HEAD -- <each path in Coverage>`. Any line there means run the check. A change elsewhere that changes what these files call (the executor's `rows` or `execute`, the store port's marks or holds) also counts.

## Run it

From the repo root:

```
PATH="/opt/homebrew/opt/node@24/bin:$PATH" npx vitest run --project station features/bill-and-receipt/station/tests/money-effects
```

It runs the three `money-effects*.test.ts` files in about 40 s (the S2 searches run 1,300 to 2,800 schedules each). The default `pnpm run ci` runs them too, in the gate's `test` step, because the station project includes `features/*/station/**/*.test.ts`. Add `MONEY_EFFECTS_SHOW=1` and `--silent=false` to print the mutants' counterexamples. To print one schedule's full trace, take the schedule from a failure (`Counterexample.schedule`) and run, for example:

```
MONEY_EFFECTS_REPLAY='{"story":"S2 a void holds the next sale, across a restart","subject":"today","picks":[0,0,0,0,0,0,0,0,1],"cutBeforeWrite":40,"failWrite":null}' npx vitest run --project station --silent=false features/bill-and-receipt/station/tests/money-effects.test.ts -t 'replays one schedule'
```

## Expected results on today's code

- money-effects.test.ts: S1, S2t, S2s, S2l and S3 (approve, timeout, decline) pass. Each past bug put back is found: J5C1ZCYF (af93a9c3 reverted) and J5C1ZCYF as found (af93a9c3 and 139d9484 reverted). Reverting only 139d9484 passes, because the two #266 fixes overlap.
- money-effects-runtime-bugs.test.ts: the control passes. PEGED1Z6 (516d0c46 reverted) breaks "restart parks only a sent sale", 3S1WBFVE (7bcd7326 reverted) breaks M2 one at a time, and F2 (7dd7bd47 reverted) breaks M2 one at a time in S2.
- money-effects-findings.test.ts: what this check found, each fixed on main since, passes: M3 (#303, b94a0e2c) records a refused settling command, keeps the charge on the follow-ups and alerts the manager; F1 (6687e88c, 65e6f21c) runs an approved charge whose settling append the disk refused once, and ends it in a bill or a void with no later append; F2 (7dd7bd47) holds the terminal across a restart for the interrupted call's whole bound.

## Reading a counterexample

A failure prints the property, then the run as numbered lines in the code's words, then why it broke. For example (J5C1ZCYF with af93a9c3 reverted):

```
 16. 12:15:45 #1 the bank answers late
 17. 12:16:00 #1 resolve attempt …24cc reaches the terminal
 18. 12:16:00 #1 the station hears resolve attempt …24cc: approved
 19. 12:16:00 #1 warns: the station effect 'hear a late answer' settled 'tender attempt parked' … with 'resolve attempt', which was refused: attempt closed
End: the station heard approval 000001 for attempt …24cc and it ended abandoned with neither a bill nor a void.
```

`#n` is the station's incarnation, which goes up at each power cut. A line such as `the same two lines 42 more times` folds the 15 s resolve tries.

## Real bug or harness error

It is a harness or model error, to fix in `money-effects/`, when a numbered line could not happen at a kiosk:

- an answer delivered to a call that never left, or delivered twice;
- the clock going back, or a timer firing before its deadline;
- a store or terminal call by an incarnation after its power cut;
- the terminal counted busy past the contract bound, or free before its answer (the emulator's `voidsWaitForStaff` waits forever and the X990 does not, so an answer past the bound frees nothing);
- `harness: the counterexample did not replay the same way` (something in the run is not the harness's: a real timer, `Math.random` or `Date.now`);
- `harness: the station never went quiet`, or a story's tap refused.

Anything else is a finding. Report it with the numbered lines. Do not narrow a story, lower a bound or edit a property until it passes, and do not change product code unless the user asks.

## Bounds and what is not covered

Inside each story's window, a run may hold up to `delays` answers past a stop (1 in CI, 2 for the J5C1ZCYF as-found search). The terminal's `charge`, `resolve`, `void` and `hearVoid` answers are all scheduled this way. A void owed holds only its own draft (G56, `void owed`), so the S2 stories' next sale is the next diner's, on an order built before the first Pay (it touches no terminal), and only their Pay is placed in the window. Each outside action happens at most once, at any stop. The bank's late answer is placed once per stretch between two terminal calls, where its placements are equivalent. A run has at most one power cut before any write and one disk refusal of any write. Outside the window every stop takes the default. An answer arrives at once, at a later stop, or never: a delivery between two stops shifts later timers and is not tried. Store calls are never reordered, because the device store runs each call in one event-loop turn (seams/station-event-store/device/store.ts). Not covered: the GHL and X990 device adapters, refunds and batch close, the receipt reprint effect (printer seam, only on a staff reprint), more than one cut or refusal per run, and any order outside a window. A void staff finish after the station stopped waiting is told to the emulator before the void (`voidLate`), so `hearVoid` hears it at its first try, never later.

## When a change is intended

Thresholds (timeouts, holds, the park window) are read from the effects and `TENDER_DEFAULTS`, so they need no edit. A new terminal call, effect or settling command needs a story or an action in `money-effects/stories.ts` and `money-effects/world.ts`. A runtime mutant whose anchor stops matching fails with `re-derive <run> against effects.ts`. Re-apply the historical change to the new text in `money-effects/mutants.ts` and confirm it is still found. A registry mutant that throws `re-derive` needs the same.

## Coverage and sync

Sync commit: `2cc53785` (origin/main). Move it forward only after you confirm the check still describes the code at the new commit and every result above is as expected.

| File | What the check runs or reads |
| --- | --- |
| packages/station/src/runtime/effects.ts | all of it: drain, runAtMostOnce, runAtLeastOnce, recoverAtMostOnce, holdSeam, keepHold, waitForSeam, settle, start, appended; the two runtime mutants edit it in memory |
| packages/station/src/runtime/executor.ts | oneAtATime, keepDay (reactions before every command and rows read), decideAndAppend |
| packages/station/src/runtime/boot.ts | bootStation's wiring and the hooks the harness takes (clock, after, devices, store, random, registry, warn) |
| features/bill-and-receipt/domain/card-charge.ts | cardCharge |
| features/bill-and-receipt/domain/after-the-terminal.ts | hearLateAnswer, cardVoid, hearLateVoid, abandonParkedAttempts, sendOwedVoids, paymentFollowUps |
| features/bill-and-receipt/domain/tender-decider.ts | start tender attempt (its `void owed`), record rail answer, record refused answer, resolve attempt, abandon attempt, send void, record void answer |
| features/bill-and-receipt/domain/tender-projections.ts | tenderAttempts (the oracles read it) |
| features/bill-and-receipt/domain/payment-alerts.values.ts | managerAlerts (M3's alert) |
| seams/card-terminal/emulator/index.ts | every answer and control the stories use, `hearVoid` and `voidLate` included |
| seams/station-event-store/emulator/index.ts | the store each run writes to, on the harness clock (its `started` marks' times); cuts and refusals wrap it |
