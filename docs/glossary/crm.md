# CRM

Members and what the business gives them: member passes, offers and campaigns, vouchers, cash voucher cards, cashback. The cashier and the unattended station redeem them; POS never imports CRM.

## Terms

| Term | Meaning |
|---|---|
| member | See shared.md |
| member pass | The QR a member shows to be identified at a station |
| voucher | One issued copy of an offer, held by one member, redeemed on a bill (CONTEXT: never coupon) |
| cash voucher card | A printed card worth a cash amount, scanned at a station; held, then redeemed or released. Not a member's voucher |
| voucher reference | Eight characters under a voucher's name that the member reads out and staff search by; a cash voucher card is found by its printed serial, never its code |
| hold | Setting a voucher or a card aside for one bill while it is paid |
| redeem | Using a voucher or a card on a paid bill. Used up is `already redeemed` |
| lapsed | Past its last valid day (CONTEXT: never expired). Today's `expired` refusal is renamed with lane 4 |
| dining mode | Dine in, takeaway, delivery. CRM code still says `order type` in places; new names say dining mode |

Command and event names below are on the wire (stored events, station builds) and stay as they are (README rule 9).

## Feature `crm`

### Commands

| Name | Meaning | Emits |
|---|---|---|
| `advance campaign run` | moves the campaign on to the next members | `campaign run advanced`, `campaign run finished` |
| `archive offer` | takes an offer out of the catalogue | `offer archived` |
| `change crm settings` | changes the sign-up settings | `crm settings changed` |
| `collect bill rewards` | a member collects the cashback a kiosk bill offered, with the code of its QR | `bill rewards collected`, `cashback earned`, `member tier changed` |
| `collect game reward` | gives a member the voucher of the closest reward tier their bowl weight guess reached, from the browser that played it | `voucher issued` |
| `define segment` | describes a group of members by what they did | `segment defined` |
| `end campaign` | ends a campaign | `campaign ended` |
| `enter campaign` | scans a QR code and takes its voucher | `voucher issued`, `draw claimed`, `card claimed` |
| `erase member` | erases a member's phone, name and birthday | `member erased` |
| `export members` | exports members to Excel, with full phone and birthday | `members exported` |
| `export vouchers` | exports the given vouchers list | `vouchers exported` |
| `give card back` | lets the cash voucher card go | `card released` |
| `give voucher back` | lets go of a member's voucher its order no longer uses | `voucher released` |
| `hold card` | scans a cash voucher card at the kiosk | `card hold lapsed`, `card held`, `unrecognised card scanned` |
| `hold voucher` | keeps a member's voucher for the order on its screen, so no other order can use it | `voucher hold lapsed`, `voucher released`, `voucher held` |
| `identify member` | scans a member's QR code at the counter | `member identified`, `visit attributed` |
| `issue campaign voucher` | gives or holds back one voucher of the campaign | `voucher issued`, `voucher withheld` |
| `join` | types the code, chooses which messages to get, and joins | `member joined`, `consent recorded`, `voucher issued`, `voucher withheld`, `draw claimed`, `card claimed`, `member pass issued`, `member referred`, `referral qualified`, `sign-up code rejected` |
| `keep draft holds` | says its diner is still at the order, so the voucher or card it keeps stays kept | `draft holds kept` |
| `lapse card holds` | lets go of cards a kiosk held and never came back for | `card hold lapsed` |
| `lapse voucher holds` | frees the vouchers kept by a kiosk that went quiet | `voucher hold lapsed` |
| `lapse vouchers` | marks unused vouchers past their last day as lapsed | `voucher lapsed` |
| `make draw` | presses the voucher station's button | `draw made` |
| `number member` | gives a member who joined before member numbers their number | `member numbered` |
| `offer bill rewards` | a paid kiosk bill offers its diner the cashback each tier earns, behind a one-time code | `bill rewards offered` |
| `open join page` | scans a QR code, which opens the join page | `card scanned` |
| `print cards` | makes a print run of cards | `cards printed` |
| `publish offer` | adds an offer to the catalogue | `offer published`, `campaign set`, `voucher revised`, `offer revised`, `automatic offer published` |
| `record offer use` | counts an automatic offer used on a paid bill, once, and for each member diner | `offer use recorded` |
| `record sign-up code delivery` | notes whether the code reached the phone | `sign-up code sent`, `sign-up code not delivered`, `sign-up codes paused` |
| `redeem card at payment` | uses up the cash voucher card on the confirmed order | `card hold lapsed`, `card redeemed` |
| `redeem voucher` | uses one of the member's vouchers | `voucher redeemed`, `referral qualified`, `voucher issued`, `voucher withheld` |
| `redeem voucher at payment` | uses up the member's voucher on the bill it issued | `voucher hold lapsed`, `voucher redeemed`, `referral qualified`, `voucher issued`, `voucher withheld` |
| `reveal member details` | looks at members' gender and age | `member details revealed` |
| `reveal member phone` | looks at one member's full phone | `member phone revealed` |
| `revoke voucher` | takes back a voucher | `voucher revoked`, `voucher hold lapsed` |
| `set campaign` | sets up a campaign | `campaign set` |
| `set cashback terms` | sets the cashback terms members read behind the cashback (i) | `crm settings changed` |
| `set combining rule` | chooses how automatic offers that all apply to one bill combine | `crm settings changed` |
| `set count start` | sets the date the staff's Members dashboard counts from | `crm settings changed` |
| `set membership pictures` | sets the pictures on the member page | `crm settings changed` |
| `set game rewards` | sets a game campaign's reward tiers (how close a guess must be for each offer) and the rewards a member may collect a day | `game rewards set` |
| `set offer image` | sets the picture on an offer's vouchers | `offer image set` |
| `publish programme` | publishes the membership programme: its tiers, what each gives, the rounding and the limits | `programme published` |
| `set voucher conditions` | sets the default terms and conditions for new vouchers, the group's and each brand's | `crm settings changed` |
| `set voucher station` | points a voucher station at a campaign | `voucher station set` |
| `sign in member` | signs in on a new phone with a code | `member pass issued`, `voucher issued`, `voucher withheld`, `draw claimed`, `card claimed`, `sign-up code rejected` |
| `start campaign run` | sends a campaign to a group's members | `campaign run started` |
| `start sign-up` | asks for a sign-up code for their phone | `sign-up code requested` |
| `tighten sign-up code limits` | brings the group's stored sign-up code limits no looser than the defaults, once per group | `sign-up code limits tightened`, `crm settings changed` |
| `unlock sign-up phone` | lets a phone locked out of sign-up codes ask for a new code at once | `sign-up phone unlocked` |
| `verify sign-up code` | types the sign-up code on its own page | `sign-up code verified`, `sign-up code rejected` |
| `view voucher` | opens a voucher on their phone | `voucher viewed` |
| `void cards` | voids a range of cards | `cards voided` |
| `withdraw consent` | stops messages to a member on one channel | `consent withdrawn` |

### Events

| Name | Meaning |
|---|---|
| `automatic offer published` | The automatic offer was added to the catalogue |
| `bill rewards collected` | A member collected a kiosk bill's cashback, once |
| `bill rewards offered` | A paid kiosk bill offered its diner what it earns at each tier |
| `campaign ended` | The campaign ended |
| `campaign run advanced` | The campaign moved on to more members |
| `campaign run finished` | The campaign reached every member of the group |
| `campaign run started` | The campaign started going out |
| `campaign set` | The campaign was set up |
| `card claimed` | The card was claimed |
| `card held` | The card was held for the order |
| `card hold lapsed` | The card's hold lapsed |
| `card redeemed` | The card was used |
| `card released` | The card was let go |
| `card scanned` | The card was scanned |
| `cards printed` | The cards were printed |
| `cards voided` | The cards were voided |
| `cashback earned` | Cashback was added to a member for a collected bill |
| `consent recorded` | Which messages they agreed to was recorded, channel by channel |
| `consent withdrawn` | Messages on one channel were stopped |
| `crm settings changed` | The sign-up settings changed |
| `draft holds kept` | A kiosk kept its voucher or card for the order a while longer |
| `draw claimed` | The draw was claimed |
| `draw made` | A draw was made |
| `game rewards set` | The game's reward tiers were set |
| `member details revealed` | A manager was shown members' gender and age |
| `member erased` | The member's personal details were erased |
| `member identified` | The member was identified at the counter |
| `member joined` | A new member joined |
| `member numbered` | A member who joined before member numbers got one |
| `member pass issued` | The phone now holds the member pass |
| `member phone revealed` | A manager was shown a member's full phone |
| `member referred` | The new member was linked to the friend who invited them |
| `member tier changed` | A member's recorded tier changed |
| `members exported` | A manager exported members to Excel, with full phone and birthday |
| `vouchers exported` | A manager exported the given vouchers list: how many rows, never a full phone or a card's code |
| `offer archived` | The offer was taken out of the catalogue |
| `offer image set` | The offer's vouchers show a new picture |
| `offer published` | The offer was added to the catalogue |
| `offer revised` | The offer's new terms reach its campaigns and the vouchers already given |
| `offer use recorded` | An automatic offer was used on a paid bill |
| `programme published` | The membership programme was published as its next revision |
| `referral qualified` | The invite earned its reward |
| `segment defined` | The group of members was described |
| `sign-up code limits tightened` | The group's sign-up code limits were brought to the defaults or tighter |
| `sign-up code not delivered` | The code could not be sent |
| `sign-up code rejected` | A wrong code was typed |
| `sign-up code requested` | A sign-up code was asked for |
| `sign-up code sent` | The code was sent to the phone |
| `sign-up code verified` | The right code was typed |
| `sign-up codes paused` | The day's sign-up codes are spent: new codes pause until tomorrow |
| `sign-up phone unlocked` | A manager let a locked phone ask for a new code |
| `unrecognised card scanned` | A code no card has was scanned |
| `visit attributed` | A visit was counted for the campaign |
| `voucher held` | A kiosk kept a voucher for its order |
| `voucher hold lapsed` | A kiosk order's hold on a voucher ended |
| `voucher issued` | A voucher was given |
| `voucher lapsed` | A voucher lapsed unused |
| `voucher redeemed` | A voucher was used |
| `voucher released` | A kiosk let a voucher go |
| `voucher revised` | A voucher already given follows the new terms |
| `voucher revoked` | A voucher was taken back |
| `voucher station set` | The voucher station now draws from the campaign |
| `voucher viewed` | The member saw the voucher |
| `voucher withheld` | A voucher was held back |

### Projections

| Name | Meaning |
|---|---|
| `automatic-offers` | looks at the automatic offers |
| `automatic-offers-public` | shows customers the automatic offers, without their limits |
| `bill-reward-offers` | looks at each kiosk bill's offered cashback and who collected it |
| `campaign-index` | looks at the campaigns giving vouchers now |
| `campaign-results` | looks at how the campaign did |
| `campaign-runs` | looks at how far each campaign has gone out |
| `campaigns` | looks at the campaigns |
| `card-scan-guard` | looks at the unknown codes scanned at each kiosk |
| `card-history` | one cash voucher card's life at the stations, by print run and serial: held, let go or lapsed, used |
| `card-states` | looks at the cash voucher cards in use |
| `cash-card-results` | looks at what each cash voucher run's cards took off, per range, outlet and business day |
| `cashback-terms` | looks at the cashback terms members read |
| `code-budget` | looks at today's sign-up codes against the daily budget |
| `code-delivery` | checks whether the code reached the phone |
| `collected-game-rewards` | counts the game rewards each member collected each day |
| `combining-rule` | looks at how automatic offers combine |
| `crm-settings` | looks at the sign-up settings |
| `draft-vouchers` | looks at the card or voucher each kiosk order keeps or used |
| `draws` | looks at the draws |
| `former-tiers` | looks at the tiers of the points rules set before the first programme |
| `game-reward-collectors` | lists the guesses whose reward was collected |
| `game-rewards` | shows players the game's reward tiers and their terms |
| `identifications` | looks at the scans at the counter |
| `invite-codes` | looks up whose invite code it is |
| `invites` | looks at the invites and what they earned |
| `lapse-calendar` | looks at which vouchers end on which day |
| `member-activity` | looks at members' visits |
| `member-count` | looks at how many members there are |
| `member-vouchers` | looks at the member's vouchers the kiosk shows |
| `members` | looks at the member list |
| `membership` | looks at the member's number, cashback, spend and tier |
| `membership-pictures` | looks at the member page's pictures |
| `offer-images` | looks at the offers' pictures |
| `offer-use` | looks at how often each automatic offer was used |
| `offer-use-by-bill` | looks at the bills each automatic offer was used on |
| `offer-use-by-member` | looks at how often each member used each automatic offer |
| `offer-vouchers` | looks at the vouchers given of each offer |
| `offers` | looks at the voucher catalogue |
| `open-card-holds` | looks at the cards held now |
| `open-referral` | looks at the invite campaign open now |
| `open-voucher-holds` | looks at the vouchers kiosks keep for an order right now |
| `print-runs` | looks at the print run |
| `programme` | looks at the membership programme in force |
| `programme-revisions` | looks at every published version of the membership programme |
| `receipt-vouchers` | looks at the card or voucher each receipt used |
| `segments` | looks at the groups of members |
| `sign-ups` | looks at the sign-ups |
| `voucher-history` | one member voucher's life: given, seen, revised, held and let go or lapsed, used, revoked or lapsed unused |
| `voucher-holds` | looks at the vouchers kiosks keep or kept for an order |
| `voucher-stations` | looks at which campaign each voucher station draws from |
| `vouchers` | looks at the vouchers |

### Records

| Name | Meaning |
|---|---|
| `member` | a member and their details |
| `member pass` | the QR a member shows at a station |
| `phone challenge` | a one-time code sent to a phone to prove it |

### Refusals

| Name | Refused by |
|---|---|
| `already a member` | `join` |
| `already collected` | `collect bill rewards` |
| `already entered` | `enter campaign` |
| `already numbered` | `number member` |
| `already offered` | `offer bill rewards` |
| `already redeemed` | `redeem voucher`, `revoke voucher` |
| `another brand` | `hold card`, `hold voucher`, `redeem voucher` |
| `another currency` | `offer bill rewards` |
| `another dining mode` | `hold card`, `hold voucher` |
| `another outlet` | `hold card`, `hold voucher`, `redeem voucher` |
| `campaign ended` | `end campaign`, `enter campaign`, `make draw`, `print cards` and 3 more |
| `campaign full` | `enter campaign`, `make draw` |
| `campaign not open` | `enter campaign`, `make draw` |
| `card used` | `enter campaign` |
| `card void` | `enter campaign`, `open join page` |
| `challenge used` | `join`, `sign in member`, `verify sign-up code` |
| `code budget spent` | `start sign-up` |
| `code expired` | `join`, `sign in member`, `verify sign-up code` |
| `code not verified` | `join` |
| `codes not made` | `print cards` |
| `day closed` | `keep draft holds` |
| `discount over face value` | `redeem card at payment`, `redeem voucher at payment` |
| `draw used` | `enter campaign` |
| `earn only` | `hold voucher` |
| `ends before it starts` | `set campaign` |
| `expired` | `hold card`, `hold voucher`, `redeem card at payment`, `redeem voucher` and 2 more; to become `lapsed` with lane 4 |
| `guess already collected` | `collect game reward` |
| `guess too old` | `collect game reward`: only on the day the guess was played |
| `held on another order` | `hold card`, `hold voucher`, `redeem card at payment`, `redeem voucher` and 1 more |
| `hold lapsed` | `keep draft holds` |
| `last day before first day` | `print cards` |
| `last day passed` | `print cards` |
| `member erased` | `enter campaign`, `erase member`, `join`, `reveal member phone` and 3 more |
| `no tier for the removed tier's members` | `publish programme` |
| `no code sent` | `join`, `sign in member`, `verify sign-up code` |
| `no reward` | `collect game reward`: the guess reached no tier |
| `no rewards left today` | `collect game reward`: the member collected all the day's rewards |
| `not a card campaign` | `print cards` |
| `not a draw campaign` | `set voucher station` |
| `not a fixed amount` | `print cards` |
| `not a game campaign` | `set game rewards`, `collect game reward` |
| `not a member` | `enter campaign`, `erase member`, `number member`, `reveal member details` and 3 more |
| `not a voucher station` | `set voucher station` |
| `not an audience campaign` | `start campaign run` |
| `not at a cashier station` | `identify member`, `redeem voucher` |
| `not at a voucher station` | `make draw` |
| `not at an unattended station` | `give card back`, `give voucher back`, `hold card`, `hold voucher` and 4 more |
| `not held` | `redeem card at payment`, `redeem voucher at payment` |
| `not opted in` | `withdraw consent` |
| `not this member's voucher` | `hold voucher`, `redeem voucher` |
| `not valid yet` | `hold card`, `hold voucher`, `redeem voucher` |
| `not with a voucher card` | `hold voucher`, `redeem voucher at payment` |
| `not with an e-voucher` | `hold card`, `redeem card at payment` |
| `nothing held` | `keep draft holds` |
| `nothing to earn` | `offer bill rewards` |
| `notice outdated` | `join` |
| `offer archived` | `archive offer`, `publish offer`, `set campaign`, `set offer image` |
| `offer given automatically` | `publish offer`, `set campaign` |
| `offer given by voucher` | `publish offer` |
| `offer listed twice` | `set campaign` |
| `offer not in campaign` | `enter campaign`, `print cards`, `set campaign`, `start sign-up` |
| `one offer only` | `set campaign` |
| `one voucher per visit` | `redeem voucher` |
| `outside its days and hours` | `hold card`, `hold voucher`, `redeem voucher` |
| `outside the print run` | `void cards` |
| `over budget` | `enter campaign`, `make draw` |
| `phone not locked` | `unlock sign-up phone` |
| `random one needs two offers` | `set campaign` |
| `rate falls at a higher tier` | `publish programme` |
| `referral campaign open` | `set campaign` |
| `resend too soon` | `start sign-up` |
| `newer revision published` | `publish programme` |
| `revoked` | `hold voucher`, `redeem voucher`, `redeem voucher at payment`, `revoke voucher` |
| `scan the member QR again` | `hold voucher`, `redeem voucher` |
| `second card` | `hold card`, `redeem card at payment` |
| `second voucher` | `hold voucher`, `redeem voucher at payment` |
| `source in use` | `set campaign` |
| `source listed twice` | `set campaign` |
| `tier id taken` | `publish programme` |
| `too many attempts` | `join`, `sign in member`, `verify sign-up code` |
| `too many codes` | `start sign-up` |
| `too many unknown codes` | `hold card` |
| `unknown campaign` | `end campaign`, `enter campaign`, `print cards`, `set campaign` and 2 more |
| `unknown card` | `open join page` |
| `unknown challenge` | `join`, `record sign-up code delivery`, `sign in member`, `verify sign-up code` |
| `unknown guess` | `collect game reward`: no such guess, or not from this browser or member |
| `unknown invite code` | `join` |
| `unknown item` | `publish offer` |
| `unknown member pass` | `identify member` |
| `unknown offer` | `archive offer`, `publish offer`, `record offer use`, `set campaign` and 1 more |
| `unknown outlet` | `publish offer`, `set campaign` |
| `unknown print run` | `void cards` |
| `unknown reward code` | `collect bill rewards` |
| `unknown run` | `advance campaign run`, `issue campaign voucher` |
| `unknown segment` | `define segment`, `publish offer`, `set campaign`, `start campaign run` |
| `unknown voucher` | `revoke voucher`, `view voucher` |
| `used` | `hold card`, `hold voucher`, `redeem card at payment`, `redeem voucher at payment`; to become `already redeemed` with lane 4 |
| `voided` | `hold card`, `redeem card at payment` |
| `collect window closed` | `collect bill rewards` |

## Feature `bowl-weight-game`

The kiap guessing game: a player fills a bowl by tong picks of menu items, each pick adding a fixed weight per item, and guesses the bowl's weight. The closer the guess, the rarer the reward, which crm gives as a voucher (`collect game reward`).

### Commands

| Name | Meaning | Emits |
|---|---|---|
| `guess bowl weight` | weighs a player's bowl from its tong picks and records the guess, how far off it was and how close | `bowl weight guessed` |
| `open game challenge` | makes a game challenge link a player sends to friends, carrying the guess to beat | `game challenge opened` |
| `open game page` | records that a player opened the game, where they came in from and the game challenge that brought them | `game page opened` |
| `set game settings` | sets the practice and real rounds a day, the leaderboard period and who may play the real round | `game settings set` |
| `set tong pick weights` | sets the grams one tong pick adds for each menu item in the game, and which menu items are in it | `tong pick weights set` |

### Events

| Name | Meaning |
|---|---|
| `bowl weight guessed` | A player guessed the weight of their bowl |
| `game challenge opened` | A player made a game challenge link |
| `game page opened` | A player opened the game |
| `game settings set` | The game settings were set |
| `tong pick weights set` | The tong pick weights were set |

### Projections

| Name | Meaning |
|---|---|
| `game-challenges` | lists each game challenge, the guess to beat, and how many came in and played |
| `game-guesses` | lists every guess, newest first |
| `game-leaderboard` | shows the closest real guesses of a leaderboard period (a day, a week from Monday, or a month) |
| `game-members` | lists each member who played signed in, and the real rounds they used today |
| `game-page-opens` | counts the game opens each day, by where players came in from and by device |
| `game-players` | lists each player browser: rounds used today and in all, and the game challenge that brought it |
| `game-settings` | shows how the game runs and the menu items in it |
| `tong-pick-weights` | shows the grams one tong pick adds for each menu item |

### Refusals

| Name | Refused by |
|---|---|
| `bowl of zero` | `guess bowl weight`: the bowl has no tong picks |
| `game challenge code taken` | `open game challenge` |
| `no practice rounds left` | `guess bowl weight` |
| `no real rounds left` | `guess bowl weight`: counted per member across browsers, and per browser |
| `no tong pick weights` | `guess bowl weight`, `set game settings` |
| `not a member` | `guess bowl weight`: the real round is for members only and the player has not signed in |
| `not in the game` | `guess bowl weight`: a menu item with no tong pick weight |
