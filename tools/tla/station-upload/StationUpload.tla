---------------------------- MODULE StationUpload ----------------------------
(***************************************************************************)
(* A kiosk's cloud outbox and the cloud's ingest route, as fnb-pos         *)
(* docs/spec/station-stream-epoch.md 3.3, 10.2, 10.6 and 10.9 describe     *)
(* them and makan-os builds the cloud half:                                *)
(*   packages/cloud/src/http/ingest.ts      streamIngest                   *)
(*   packages/cloud/src/store/pg-store.ts   ingest, keepAside              *)
(*   features/organisation/domain/decider.ts 'keep stream events aside'    *)
(* The station half (the outbox of 10.6) is not built yet; this models     *)
(* what 10.6 says it does.                                                 *)
(*                                                                         *)
(* One station, its series (streams) 1..NSeries, each sold as a fixed      *)
(* plan of appends (one command's events, written together). An append is *)
(* `fit` when it fits its stream's binding, else the cloud keeps it aside. *)
(*                                                                         *)
(* Granularity: each database transaction of the cloud is one atomic step; *)
(* the steps between them are where a crash, a concurrent request or a    *)
(* restore can land. A request handler is a process with a program        *)
(* counter: "loop" (book the longest fitting run, then look at the next   *)
(* append), "record" (the keep-aside command: one transaction) and        *)
(* "bodies" (store.keepAside: another transaction, which moves the        *)
(* cursor). A handler can crash between any two of them.                   *)
(*                                                                         *)
(* Faults, bounded by MaxFaults in all: a lost request or answer, a       *)
(* crashed request handler, a crashed station (it forgets everything but  *)
(* its store and its acknowledged record), a cloud restored from a backup.*)
(* Requests are duplicated by the station's own resends, and any request  *)
(* may be handled by two handlers at once.                                 *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS
  Plan,         \* [series -> Seq([len: Nat, fit: BOOLEAN])]: what the station sells, append by append
  MaxBatch,     \* the most events one upload carries (200 in the build)
  StopAfter,    \* the safety stop: appends kept aside a day before the stream is held (3 in the build)
  Handlers,     \* the cloud's request handlers that may run at once
  MaxFaults,    \* how many faults a behaviour holds
  ProbeOnRestore \* a proposed fix: answers name the cloud's store generation, which a restore raises; a new one probes every series

Series == DOMAIN Plan
NSeries == Cardinality(Series)

Min(a, b) == IF a < b THEN a ELSE b
Max(a, b) == IF a > b THEN a ELSE b

\* Where append a of series s ends: its last sequence; 0 for no append.
RECURSIVE LastOf(_, _)
LastOf(s, a) == IF a = 0 THEN 0 ELSE LastOf(s, a - 1) + Plan[s][a].len
FirstOf(s, a) == LastOf(s, a - 1) + 1
Total(s) == LastOf(s, Len(Plan[s]))
Seqs(s) == 1..Total(s)
AppendOf(s, q) == CHOOSE a \in 1..Len(Plan[s]) : FirstOf(s, a) <= q /\ q <= LastOf(s, a)
Fits(s, q) == Plan[s][AppendOf(s, q)].fit
MaxSeq == Max(Total(1), IF NSeries > 1 THEN Total(2) ELSE 0)

VARIABLES
  \* the station
  current,    \* the series it sells in; a reset rolls it to the next
  sold,       \* [s -> appends written to its store]
  acked,      \* [s -> its own record of what the cloud acknowledged]: persisted, never moves back
  from,       \* [s -> the cursor the cloud last answered]: where it sends from; lost on a crash
  probing,    \* [s -> it must learn the cloud's true cursor of s]: lost on a crash
  seenGen,    \* the highest store generation an answer named (only with ProbeOnRestore)
  \* the network
  requests,   \* uploads on their way: [s, after, to, unsent]
  answers,    \* answers on their way: [s, cursor, kind]
  \* the cloud's database
  cursor,     \* [s -> ingest_cursors.cursor]
  booked,     \* [s -> [q -> how many times events holds (s, q)]]
  keptBodies, \* [s -> sequences kept_aside_events holds as 'does not fit']
  keptRecs,   \* [s -> the keptAsideIds (first sequences) of the kept-aside-events projection]
  keptToday,  \* [s -> held-streams.keptAsideToday]
  held,       \* [s -> held-streams.held]
  generation, \* how many times the cloud was restored
  backup,     \* a copy of the four above, or <<>> before one is taken
  \* the cloud's request handlers
  pc, hMsg, hPieces, hNext, hCursor, hRest,
  \* faults so far
  faults,
  clashed     \* the cloud answered 'sequence held by another event' at least once

station == <<current, sold, acked, from, probing, seenGen>>
net == <<requests, answers>>
db == <<cursor, booked, keptBodies, keptRecs, keptToday, held, generation>>
handlers == <<pc, hMsg, hPieces, hNext, hCursor, hRest>>
vars == <<station, net, db, backup, handlers, faults, clashed>>

Written(s) == LastOf(s, sold[s])

Request == [s: Series, after: 0..MaxSeq, to: 0..MaxSeq, unsent: 0..MaxSeq]
Answer == [s: Series, cursor: 0..MaxSeq, kind: {"ok", "gap", "held back"}, gen: Nat]
Piece == [a: Nat, from: Nat, thru: Nat, fit: BOOLEAN]

TypeOK ==
  /\ current \in Series
  /\ sold \in [Series -> Nat]
  /\ acked \in [Series -> 0..MaxSeq] /\ from \in [Series -> 0..MaxSeq]
  /\ probing \in [Series -> BOOLEAN]
  /\ requests \subseteq Request /\ answers \subseteq Answer
  /\ cursor \in [Series -> 0..MaxSeq]
  /\ pc \in [Handlers -> {"idle", "loop", "record", "bodies"}]
  /\ faults \in 0..MaxFaults

Init ==
  /\ current = 1
  /\ sold = [s \in Series |-> 0]
  /\ acked = [s \in Series |-> 0]
  /\ from = [s \in Series |-> 0]
  /\ probing = [s \in Series |-> FALSE]
  /\ seenGen = 0
  /\ generation = 0
  /\ requests = {} /\ answers = {}
  /\ cursor = [s \in Series |-> 0]
  /\ booked = [s \in Series |-> [q \in Seqs(s) |-> 0]]
  /\ keptBodies = [s \in Series |-> {}]
  /\ keptRecs = [s \in Series |-> {}]
  /\ keptToday = [s \in Series |-> 0]
  /\ held = [s \in Series |-> FALSE]
  /\ backup = <<>>
  /\ pc = [h \in Handlers |-> "idle"]
  /\ hMsg = [h \in Handlers |-> CHOOSE r \in Request : TRUE]
  /\ hPieces = [h \in Handlers |-> <<>>]
  /\ hNext = [h \in Handlers |-> 1]
  /\ hCursor = [h \in Handlers |-> 0]
  /\ hRest = [h \in Handlers |-> [from |-> 0, thru |-> 0]]
  /\ faults = 0
  /\ clashed = FALSE

-----------------------------------------------------------------------------
(* The station *)

\* A sale: the next append of the current series, written whole.
Sell ==
  /\ sold[current] < Len(Plan[current])
  /\ sold' = [sold EXCEPT ![current] = @ + 1]
  /\ UNCHANGED <<current, acked, from, probing, seenGen, net, db, backup, handlers, faults>>

\* A reset: the station binds again and sells into the next series; the closed one drains.
Roll ==
  /\ current < NSeries
  /\ current' = current + 1
  /\ UNCHANGED <<sold, acked, from, probing, seenGen, net, db, backup, handlers, faults>>

\* A series has nothing left to send to the cloud, as the station knows it.
Drained(s) == from[s] >= Written(s) /\ ~probing[s]

\* 3.3, 10.6: closed series drain first, oldest first; a probe sends the last acknowledged event again.
Send(s) ==
  /\ s <= current
  /\ \A t \in Series : t < s => Drained(t)
  /\ ~Drained(s)
  /\ LET r == IF from[s] < Written(s)
                THEN [s |-> s, after |-> from[s], to |-> Min(Written(s), from[s] + MaxBatch), unsent |-> Written(s) - Min(Written(s), from[s] + MaxBatch)]
                ELSE [s |-> s, after |-> Max(acked[s] - 1, 0), to |-> acked[s], unsent |-> Written(s) - acked[s]]
     IN requests' = requests \cup {r}
  /\ UNCHANGED <<station, answers, db, backup, handlers, faults>>

\* 10.6: send from the answered cursor; the acknowledged record never moves back; an answer below it probes every series.
Receive(m) ==
  /\ m \in answers
  /\ answers' = answers \ {m}
  /\ IF ProbeOnRestore /\ m.gen < seenGen
     THEN \* the fix: an answer of a store since restored says nothing of the cloud now
          UNCHANGED <<acked, from, probing, seenGen>>
     ELSE
     LET restored == ProbeOnRestore /\ m.gen > seenGen
         below == m.kind # "held back" /\ m.cursor < acked[m.s]
     IN /\ seenGen' = Max(seenGen, m.gen)
        /\ IF m.kind = "held back"
             THEN /\ UNCHANGED <<acked, from>>
                  /\ probing' = IF restored THEN [t \in Series |-> t <= current] ELSE probing
             ELSE /\ from' = [from EXCEPT ![m.s] = m.cursor]
                  /\ acked' = [acked EXCEPT ![m.s] = Max(@, m.cursor)]
                  /\ probing' = IF below \/ restored
                                  THEN [t \in Series |-> t <= current /\ t # m.s]
                                  ELSE [probing EXCEPT ![m.s] = FALSE]
  /\ UNCHANGED <<current, sold, requests, db, backup, handlers, faults>>

\* The proposed fix's other half: the down-sync pull (every 30 s) also names the store generation.
Pull ==
  /\ ProbeOnRestore
  /\ seenGen < generation
  /\ seenGen' = generation
  /\ probing' = [t \in Series |-> t <= current]
  /\ UNCHANGED <<current, sold, acked, from, net, db, backup, handlers, faults>>

\* The station restarts: its store and acknowledged record stay; it probes each closed series once.
StationCrash ==
  /\ faults < MaxFaults
  /\ faults' = faults + 1
  /\ from' = acked
  /\ probing' = [t \in Series |-> t < current]
  /\ UNCHANGED <<current, sold, acked, seenGen, net, db, backup, handlers>>

-----------------------------------------------------------------------------
(* The network *)

Lose ==
  /\ faults < MaxFaults
  /\ faults' = faults + 1
  /\ \/ \E r \in requests : requests' = requests \ {r} /\ UNCHANGED answers
     \/ \E m \in answers : answers' = answers \ {m} /\ UNCHANGED requests
  /\ UNCHANGED <<station, db, backup, handlers>>

-----------------------------------------------------------------------------
(* The cloud: streamIngest, request by request *)

\* appendsOf over the batch: each append the batch touches, cut to the batch.
PiecesOf(r) ==
  IF r.to <= r.after THEN <<>>
  ELSE LET lo == AppendOf(r.s, r.after + 1)
           hi == AppendOf(r.s, r.to)
       IN [k \in 1..(hi - lo + 1) |->
             LET a == lo + k - 1 IN
             [a |-> a, from |-> Max(FirstOf(r.s, a), r.after + 1), thru |-> Min(LastOf(r.s, a), r.to), fit |-> Plan[r.s][a].fit]]

\* "The last append may go on past the batch while the station still holds more": dropped, unless it is the only one.
Withheld(r, p) == IF r.unsent > 0 /\ Len(p) > 1 THEN SubSeq(p, 1, Len(p) - 1) ELSE p

Answered(h, s, c, kind) ==
  /\ answers' = answers \cup {[s |-> s, cursor |-> c, kind |-> kind, gen |-> generation]}
  /\ pc' = [pc EXCEPT ![h] = "idle"]

\* A handler takes an upload off the wire (a resend may be taken by two at once).
Start(h, r) ==
  /\ pc[h] = "idle"
  /\ r \in requests
  /\ requests' = requests \ {r}
  /\ hMsg' = [hMsg EXCEPT ![h] = r]
  /\ IF held[r.s]
       THEN /\ Answered(h, r.s, 0, "held back")
            /\ UNCHANGED <<hPieces, hNext, hCursor>>
       ELSE /\ pc' = [pc EXCEPT ![h] = "loop"]
            /\ hPieces' = [hPieces EXCEPT ![h] = Withheld(r, PiecesOf(r))]
            /\ hNext' = [hNext EXCEPT ![h] = 1]
            /\ hCursor' = [hCursor EXCEPT ![h] = cursor[r.s]]
            /\ UNCHANGED answers
  /\ UNCHANGED <<station, db, backup, hRest, faults>>

\* The longest run of fitting pieces from i.
RECURSIVE RunEnd(_, _)
RunEnd(p, i) == IF i <= Len(p) /\ p[i].fit THEN RunEnd(p, i + 1) ELSE i

\* pg-store ingest of lo..hi, one transaction: a gap stops it, a dealt sequence must be booked or kept aside, the rest is booked.
\* Answers the outcome; the caller sets cursor' and booked'.
IngestOutcome(s, lo, hi) ==
  IF lo > cursor[s] + 1 THEN "gap"
  ELSE IF \E q \in lo..Min(hi, cursor[s]) : booked[s][q] = 0 /\ q \notin keptBodies[s] THEN "conflict"
  ELSE "accepted"

Ingest(s, lo, hi) ==
  /\ booked' = [booked EXCEPT ![s] = [q \in Seqs(s) |-> IF q > cursor[s] /\ q >= lo /\ q <= hi THEN @[q] + 1 ELSE @[q]]]
  /\ cursor' = [cursor EXCEPT ![s] = Max(@, hi)]

\* One pass of the loop: book the run (one transaction), then look at the append after it.
Loop(h) ==
  /\ pc[h] = "loop"
  /\ LET r == hMsg[h]
         s == r.s
         p == hPieces[h]
         i == hNext[h]
         j == RunEnd(p, i)
     IN IF j > i
        THEN \* the run i..j-1: one ingest transaction
             LET lo == p[i].from
                 hi == p[j - 1].thru
                 out == IngestOutcome(s, lo, hi)
             IN CASE out = "conflict" ->
                       /\ Answered(h, s, cursor[s], "held back")
                       /\ clashed' = TRUE
                       /\ UNCHANGED <<db, hNext, hCursor, hRest>>
                  [] out = "gap" ->
                       /\ Answered(h, s, cursor[s], "gap")
                       /\ UNCHANGED <<db, hNext, hCursor, clashed, hRest>>
                  [] OTHER ->
                       /\ Ingest(s, lo, hi)
                       /\ hCursor' = [hCursor EXCEPT ![h] = Max(cursor[s], hi)]
                       /\ hNext' = [hNext EXCEPT ![h] = j]
                       /\ UNCHANGED <<pc, answers, keptBodies, keptRecs, keptToday, held, generation, clashed, hRest>>
        ELSE IF i > Len(p)
        THEN /\ Answered(h, s, hCursor[h], "ok")
             /\ UNCHANGED <<db, hNext, hCursor, clashed, hRest>>
        ELSE \* a piece that does not fit: its dealt part is checked, the rest is kept aside
             LET m == p[i]
                 c == hCursor[h]
                 restFrom == Max(m.from, c + 1)
             IN IF m.from <= c /\ IngestOutcome(s, m.from, Min(m.thru, c)) = "conflict"
                THEN /\ Answered(h, s, cursor[s], "held back")
                     /\ clashed' = TRUE
                     /\ UNCHANGED <<db, hNext, hCursor, hRest>>
                ELSE IF restFrom > m.thru
                THEN /\ hNext' = [hNext EXCEPT ![h] = i + 1]
                     /\ UNCHANGED <<pc, answers, db, hCursor, clashed, hRest>>
                ELSE IF restFrom > c + 1
                THEN /\ Answered(h, s, c, "gap")
                     /\ UNCHANGED <<db, hNext, hCursor, clashed, hRest>>
                ELSE /\ pc' = [pc EXCEPT ![h] = "record"]
                     /\ hRest' = [hRest EXCEPT ![h] = [from |-> restFrom, thru |-> m.thru]]
                     /\ hNext' = [hNext EXCEPT ![h] = i + 1]
                     /\ UNCHANGED <<answers, db, hCursor, clashed>>
  /\ UNCHANGED <<station, requests, backup, hMsg, hPieces, faults>>

\* recordKept: the 'keep stream events aside' command, one transaction, then the projection read.
Record(h) ==
  /\ pc[h] = "record"
  /\ LET s == hMsg[h].s
         id == hRest[h].from
     IN /\ CASE id \in keptRecs[s] -> UNCHANGED <<keptRecs, keptToday, held>>
              [] held[s] -> UNCHANGED <<keptRecs, keptToday, held>>
              [] keptToday[s] >= StopAfter ->
                   /\ held' = [held EXCEPT ![s] = TRUE]
                   /\ UNCHANGED <<keptRecs, keptToday>>
              [] OTHER ->
                   /\ keptRecs' = [keptRecs EXCEPT ![s] = @ \cup {id}]
                   /\ keptToday' = [keptToday EXCEPT ![s] = @ + 1]
                   /\ UNCHANGED held
        /\ IF id \in keptRecs'[s]
             THEN /\ pc' = [pc EXCEPT ![h] = "bodies"]
                  /\ UNCHANGED answers
             ELSE IF hCursor[h] > hMsg[h].after
             THEN Answered(h, s, hCursor[h], "ok")
             ELSE Answered(h, s, 0, "held back")
  /\ UNCHANGED <<station, requests, cursor, booked, keptBodies, generation, backup, hMsg, hPieces, hNext, hCursor, hRest, faults>>

\* keepBodies: store.keepAside, one transaction; the cursor moves past the run only from within it.
Bodies(h) ==
  /\ pc[h] = "bodies"
  /\ LET s == hMsg[h].s
         rest == hRest[h]
         after == IF cursor[s] >= rest.from - 1 /\ cursor[s] < rest.thru THEN rest.thru ELSE cursor[s]
     IN /\ keptBodies' = [keptBodies EXCEPT ![s] = @ \cup (rest.from..rest.thru)]
        /\ cursor' = [cursor EXCEPT ![s] = after]
        /\ hCursor' = [hCursor EXCEPT ![h] = after]
        /\ pc' = [pc EXCEPT ![h] = "loop"]
  /\ UNCHANGED <<station, net, booked, keptRecs, keptToday, held, generation, backup, hMsg, hPieces, hNext, hRest, faults>>

\* A handler dies between transactions: nothing is answered.
HandlerCrash(h) ==
  /\ pc[h] # "idle"
  /\ faults < MaxFaults
  /\ faults' = faults + 1
  /\ pc' = [pc EXCEPT ![h] = "idle"]
  /\ UNCHANGED <<station, net, db, backup, hMsg, hPieces, hNext, hCursor, hRest>>

\* The owner resumes a held stream (10.9): the day's count starts again.
Resume(s) ==
  /\ held[s]
  /\ held' = [held EXCEPT ![s] = FALSE]
  /\ keptToday' = [keptToday EXCEPT ![s] = 0]
  /\ UNCHANGED <<station, net, cursor, booked, keptBodies, keptRecs, generation, backup, handlers, faults>>

\* A nightly backup, and a restore from it (10.4): every handler is gone with the old database.
Backup ==
  /\ backup = <<>>
  /\ backup' = <<cursor, booked, keptBodies, keptRecs, keptToday, held>>
  /\ UNCHANGED <<station, net, db, handlers, faults>>

Restore ==
  /\ backup # <<>>
  /\ faults < MaxFaults
  /\ faults' = faults + 1
  /\ cursor' = backup[1] /\ booked' = backup[2] /\ keptBodies' = backup[3]
  /\ keptRecs' = backup[4] /\ keptToday' = backup[5] /\ held' = backup[6]
  /\ generation' = generation + 1
  /\ pc' = [h \in Handlers |-> "idle"]
  /\ UNCHANGED <<station, net, backup, hMsg, hPieces, hNext, hCursor, hRest>>

-----------------------------------------------------------------------------

\* Every action but the loop leaves `clashed` as it is.
Act(A) == A /\ UNCHANGED clashed

Next ==
  \/ Act(Sell) \/ Act(Roll) \/ Act(Pull) \/ Act(StationCrash) \/ Act(Lose) \/ Act(Backup) \/ Act(Restore)
  \/ \E s \in Series : Act(Send(s)) \/ Act(Resume(s))
  \/ \E m \in answers : Act(Receive(m))
  \/ \E h \in Handlers : \/ \E r \in requests : Act(Start(h, r))
                         \/ Loop(h) \/ Act(Record(h)) \/ Act(Bodies(h)) \/ Act(HandlerCrash(h))

Fairness ==
  /\ WF_vars(Act(Sell)) /\ WF_vars(Act(Roll)) /\ WF_vars(Act(Pull))
  /\ \A s \in Series : WF_vars(Act(Send(s))) /\ WF_vars(Act(Resume(s)))
  /\ WF_vars(\E m \in answers : Act(Receive(m)))
  /\ \A h \in Handlers : /\ WF_vars(\E r \in requests : Act(Start(h, r)))
                         /\ WF_vars(Loop(h)) /\ WF_vars(Act(Record(h))) /\ WF_vars(Act(Bodies(h)))

Spec == Init /\ [][Next]_vars /\ Fairness

-----------------------------------------------------------------------------
(* The promises. README.md states each in English first. *)

\* I1. No sale is booked twice.
NoDoubleBooking == \A s \in Series : \A q \in Seqs(s) : booked[s][q] <= 1

\* I2. The cloud books only what the station sold, at the place the station wrote it.
OnlySold == \A s \in Series : \A q \in Seqs(s) : booked[s][q] > 0 => q <= Written(s)

\* I3. An append that does not fit is never booked; one that fits is never kept aside.
MisfitsNeverBooked == \A s \in Series : \A q \in Seqs(s) :
  /\ (booked[s][q] > 0 => Fits(s, q))
  /\ (q \in keptBodies[s] => ~Fits(s, q))

\* I4. Nothing below the cursor is missing: every sequence up to it is booked or kept aside, and nothing past it is booked.
CursorCovers == \A s \in Series : \A q \in Seqs(s) :
  /\ (q <= cursor[s] => booked[s][q] > 0 \/ q \in keptBodies[s])
  /\ (q > cursor[s] => booked[s][q] = 0)

\* I5. Half an append never lands: its events are all booked or none is.
WholeAppendsBooked == \A s \in Series : \A a \in 1..Len(Plan[s]) :
  \A q1, q2 \in FirstOf(s, a)..LastOf(s, a) : (booked[s][q1] > 0) = (booked[s][q2] > 0)

\* I6. An append is kept aside under one id, for its first event, and counts once toward the safety stop.
WholeAppendsKept == \A s \in Series :
  /\ \A id \in keptRecs[s] : id = FirstOf(s, AppendOf(s, id))
  /\ keptToday[s] <= Cardinality(keptRecs[s])

\* I7. The station never believes the cloud holds more than it does, until the cloud is restored.
AckedBelowCursor == (backup = <<>>) => \A s \in Series : acked[s] <= cursor[s]

\* I0. No upload is answered 'sequence held by another event': with one device per stream a clash is a defect.
NoClash == ~clashed

\* I8. The acknowledged record never moves back.
AckedNeverBack == [][\A s \in Series : acked'[s] >= acked[s]]_vars

\* L1. Every sale the station makes ends booked, or kept aside if it does not fit, and the station knows it.
AllLand == <>[](\A s \in Series :
  /\ cursor[s] = Written(s)
  /\ acked[s] = Written(s))

=============================================================================
