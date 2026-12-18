------------------------- MODULE MCStationUpload -------------------------
EXTENDS StationUpload

\* Series 1: a sale, a sale that does not fit, a two-event sale (a bill and its payment). Series 2, after a reset: one sale.
MCPlan == <<
  << [len |-> 1, fit |-> TRUE], [len |-> 1, fit |-> FALSE], [len |-> 2, fit |-> TRUE] >>,
  << [len |-> 1, fit |-> TRUE] >>
>>

\* An append longer than a batch: a two-event bill that does not fit, then a two-event bill that does.
MCPlanLong == <<
  << [len |-> 2, fit |-> FALSE], [len |-> 2, fit |-> TRUE] >>,
  << [len |-> 1, fit |-> TRUE] >>
>>

\* Small enough to check every behaviour, liveness included: a sale, a sale that does not fit; after a reset, a sale.
MCPlanSmall == <<
  << [len |-> 1, fit |-> TRUE], [len |-> 1, fit |-> FALSE] >>,
  << [len |-> 1, fit |-> TRUE] >>
>>
=============================================================================
