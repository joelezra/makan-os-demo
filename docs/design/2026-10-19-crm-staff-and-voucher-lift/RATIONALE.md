# CRM staff layout, and measuring what vouchers do

Joel's rulings of 19 October 2026, and the plan for measuring vouchers once
there are bills. The boards are on the design canvas
(https://claude.ai/artifact/DwYdHqWJDsR778mdJXpopp, row "Staff · CRM
redesign"). The parity ledger (`tools/features/parity.json`, area "Member
analytics and reports", source `ours`) holds the measurement rows; this file
says why they are shaped as they are.

## The staff CRM

- The CRM is the back office for customer relationships: members, campaigns,
  vouchers and their results. It is not used at the restaurant.
- Layout is the one people know from other CRMs: a left sidebar, a top bar
  with "Ask or search" and the brand, a dark status bar at the bottom, and
  list then detail (a row opens a side panel; a campaign opens its own page).
- Nav: Home, Members, Campaigns, Vouchers, Kiosk, Kitchen, Reports, Settings.
  Modules not built yet stay in the nav, disabled and marked "Soon", so the
  end layout is visible from the start.
- Look: the kiosk's, not a separate staff look. Cream ground, the brand's red
  for actions, green for points and success, Archivo with condensed heavy
  numbers. Colours are tokens a brand kit can replace per client.
- Kit: shadcn (Radix and Tailwind) inside the command-center kit.
- Redeem is a restaurant-floor screen, so it leaves the CRM nav. Its page
  stays reachable by address as the counter's stopgap until the kiosk ships;
  the redemption rules live in the domain and the kiosk uses the same ones.
  Finding a member stays in the CRM, under Members.
- Vouchers: a voucher is made on the Vouchers page and is either added to a
  campaign (a campaign holds one to ten) or given a QR of its own. A campaign's
  page shows totals and each voucher's share of what was given and used.

## Measuring what vouchers do

Counting vouchers issued and used says how busy a campaign was, not whether it
paid. That needs bills: the kiosk, and AutoCount for bills paid elsewhere,
recording each bill with its member, the voucher used, the outlet, the
business day and the time. Until then the rows are partial.

What is already in place, and why it matters:

- **Control groups.** An audience campaign holds back members its rule chose.
  Comparing them with the members who got the voucher is the only honest
  answer to "did the voucher cause the visit", since loyal members return
  anyway.
- **Random draws.** A lucky draw gives one of its offers at random, which is
  an experiment the owner never has to set up: the offers can be compared on
  return rate and spend after the visit.
- **Source tags.** Every member carries the link or QR they joined through,
  so new members can be followed as a cohort per poster, event or campaign.
- **Reasons on vouchers.** A personalised voucher records its policy, inputs
  and reason, the trail a later agent needs to suggest rewards.

What it adds once bills exist: lift against the control group, which reward
works best, return on cost per campaign and per voucher, the value of new
members after 30, 60 and 90 days by source, and what referred friends bring
against the rewards paid. Then the loop: drop rewards that cost more than they
bring back, move budget to the ones that work, and later have the system
suggest which reward to give which member, with the reason shown and the owner
approving. Nothing is applied on its own.
