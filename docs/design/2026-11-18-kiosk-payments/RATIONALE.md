# Kiosk payments: the shape

Source: fnb-pos `docs/spec/payments.md` (merged with #52). This note records
how the spec lands in makan-os and the calls made on the way. The code is the
design; this says why.

## 1. The tender lives in bill-and-receipt

The architecture brief (2026-11-06, section 3.3) named a feature `tender` beside
`bill-and-receipt`. The tender is part of bill-and-receipt instead. Several
writes must be atomic with a tender event:

- `payment confirmed` and `bill issued`, in one append (T1, ADR 0012 D2);
- `tender attempt abandoned` (or a parked decline other than nothing presented) and `draft ended` with reason
  `payment not completed` (T8);
- the draft's discount and holds, frozen while an attempt is open (T3).

A command emits only its own feature's kinds
(`packages/contracts/src/kit/feature.ts`, the `emits` check), and a kind has one
owner (`registry.ts`). Two features would each read the other's state, which
is an import cycle (R14). One feature keeps every one of those writes in a
single append. The tender code sits in its own files
(`domain/tender-*.ts`, `checks/tender*.ts`), so it stays easy to find.

## 2. Card and QR both run on the terminal

On 18 Nov the outlet's terminal took a QR payment inside its own sale: the
kiosk sends the usual sale, the diner taps Show QR, and a wallet pays. The
answer names the wallet that paid ("TNGWALLET") and carries the wallet's
reference, with no approval code. So at Kampong Mala the QR rail is the card
terminal, not the spec's cloud QR provider: the `qr payment` seam, the
cloud's QR closure (T9, T9c) and the QR-only reasons (`qr expired`,
`provider down`, `internet lost`) are left out.

The tile the diner taps sets what the kiosk says. The answer says who paid:
an approval names its payer, a card (type and last 4) or a wallet (name and
reference). A wallet answer is kept whichever tile was tapped. The spec's
`unexpected wallet` decline (T10, the safe default until Q7) would decline a
paid, correct payment and owe a void that needs staff; the terminal answered
Q7, so it is dropped. The terminal's CT, which ends a sale with no card or QR
in time, is `nothing presented`, never counted toward the card cap. A CT after
the diner showed a wallet is not: the wallet payment may still complete, so
the attempt parks `wallet presented` and a late approval still confirms the
bill (G55).

## 2a. A void needs staff at the terminal

An ECR void (022) stops on the terminal's host menu (UOB for a card sale,
NDPS for a QR sale), then on a Confirm screen, until staff tap them. Untapped,
it ends with CT and voids nothing. Until GHL says the screens can be skipped
(G11), the station cannot void unattended. So a void is two steps:
`send void` writes `tender attempt void sent` before the frame goes out,
which alerts staff to finish it at the terminal, and `record void answer`
records voided or not done (`not finished` for the CT). A void not done stays
owed and is never sent again by itself. While a void is owed, the draft
takes no other payment (`start tender attempt` refuses `void owed`), so two
charges never stand; the kiosk asks the diner to wait for a manager. A void whose answer was lost
(unresolved) is listened for by `hear a late void`, which reads a late answer
without writing the void again; heard voided, it is recorded once (G58). The card terminal emulator plays the same: a void
ends `not finished` unless `seam card-terminal feed void-confirmed` (staff
tapping host and OK) came first, which finishes that one void only, and
`feed void-late` makes the next void answer unresolved and its late answer voided.

## 3. What the station decides, and what nobody can

Every tender command is decided at the kiosk that holds the draft and the
terminal. The cloud refuses each as decided at the station. The rail's answer
rides in the command's body from the station effect that settles the
attempt, and only the device may issue it, so nobody types an outcome. Only
the system abandons or voids, and today only the device asks the rail
again: the manager's retry from the PIN menu (11.46) is pending, tracked in
issue #298.

A manager resolves an unresolved or abandoned payment, or a void nobody
finished, only with a terminal check: what the card terminal itself shows
(payments T7a, T9a; Joel 2026-12-03): approved, with the terminal's invoice
and approval code; not charged; or a void done by hand at the terminal, on
the sale's invoice. Never an amount: a sale found approved is for what the
attempt asked. The manager records it in the command center (`record
terminal check`, the owner or the outlet's manager), it goes down to the
outlet's kiosks, and the kiosk that holds the attempt applies it as its
tender runtime (`apply terminal check`), so the decision is still the
kiosk's, against its own record. It records the manager, where the payment
stood (the alert it clears) and the evidence (`terminal check applied`), or
says why it did not apply it (`terminal check not applied`). The kiosk never
sends a void on an invoice a person typed: staff void that sale at the
terminal, which shows it first. The PIN menu has no staff identity yet, so
the terminal check comes from the command center.

## 4. Frozen on the attempt

Buzzer, clip and dining sit only in the kiosk session today. They ride on
`start tender attempt` and are frozen on `payment attempted` until the token
register and the dining option record them on the draft. The bill is priced
once, at the start, by the money engine's `priceBill`: `payment attempted`
holds every figure (totals, cashback, due and each line's amounts and tax),
and `bill issued` copies them, never pricing again (T3).

## 4a. Who drives the rail

A command answers with its own events only, and `start tender attempt`
emits `payment attempted` and nothing else: the charge goes out after that
append, so its answer cannot be in it. The rail is driven by the feature's
own station effects, which the booted station runs after each append: the
`card charge` (`domain/card-charge.ts`) charges the card terminal seam after
`payment attempted` and issues `record rail answer`; `card void`, `hear a late
answer` and the reactions `abandon parked attempts` and `send owed voids`
(`domain/after-the-terminal.ts`) issue `resolve attempt`, `abandon
attempt`, `send void` and `record void answer`. Every one of them issues as
the system, the tender runtime, and those commands accept no other actor, so
no kiosk screen or LAN peer can send a made-up answer (G71). `hear a late
answer` settles every answer it hears through `resolve attempt`, whether the
attempt is still parked or the abandon landed first (then the answer is
recorded late and an approval is voided), so it never routes on a read the
abandon can overtake. None is a cloud process
(the cloud never reaches the terminal), so the manifest declares no process
for them. A recipe line's later `--at` moves the station clock, which drives
the park window.

So a recipe's Pay line expects only `payment attempted`, and every outcome
is read from rows once the effects have run: `show tender-attempts` (state,
void) and `show draft-payments` (holding, attempts, card declines, bill).
An approval heard after the abandon is the emulator's
`late-answer-after-abandon`: it holds the approval until `seam card-terminal
feed late`, so the recipe advances the clock past the park window first and
reads no clock of its own (R07).

## 5. Card facts

The events hold the card type and the last 4 only, as branded strings with no
room for a card number (T17, 11.47). Terminal id, merchant id and batch are
nullable: the outlet's X990 answers in 106 bytes with none of them.
