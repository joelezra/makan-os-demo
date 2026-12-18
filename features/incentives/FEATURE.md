# incentives

What a crew member earns on top of pay, for their own shifts and for the team, from rules the group sets in the command center (fnb-pos docs/spec/staff-app.md A8 to A11). Paid monthly through payroll: this feature lists the totals and never moves money. MAP.gen.md beside this file lists what the code declares.

## Who uses it

- An owner or operations manager sets the rules at Incentive rules: each rule's measure, its on-time target, what it earns when met and the outlets it applies at; the monthly cap per crew member; the stars below which a Google review is bad; whether a month's totals wait for a sign-off (off by default). A change applies from the next business day, so a past shift keeps its result.
- An outlet manager enters each Google review's stars at Google reviews, for the business day it was left.
- A crew member sees, when they clock out, each rule's result for the shift and what it added to their wallet, and the team's results add when the day closes.
- An operations manager closes a month once it is over, and signs it off when sign-off is on.

## Measures

- Individual, `department on time`: of the lines the crew member's department marked done on the KDS between their clock-in and clock-out, the share done by the ticket's deadline. The roster role's department is matched to the KDS department key, case and spaces ignored.
- Team, `outlet on time`: the outlet's orders ready by their deadline that business day, settled when the day closes.
- Team, `no bad review`: no review below the bad-review stars on that business day, settled when the next business day closes, so a review left late at night counts.

Met rules pay in the order they are listed until the monthly cap is reached.

## Decisions

- A test outlet's shift earns nothing, so a rehearsal never pays real money.
- Google reviews are entered by hand for now; a Google Business Profile import is later.
- A manager's correction of an attendance scores it again on the corrected times while its month is open, replacing the earlier score in the wallet and the month's total, so pay matches the corrected record; after the month closes it keeps its score. A correction that leaves the attendance open scores nothing.
- A month can close the day after it ends; review results of its last day not settled by then are not added.
- Manager sign-off is optional and off by default (Joel, 2026-12-12).
