# Organisation

The group, its brands and legal entities, outlets, stations and staff. Every other system names these by their shared ids (shared.md).

## Terms

| Term | Meaning |
|---|---|
| station binding | A station bound to one outlet (or one stock location), with its kind and its token |
| legal entity phone | The phone a legal entity gives LHDN, kept apart and revealed to an owner only on request |
| edition | Which parts of Makan a group runs: WMS alone, POS with KDS and CRM, or the whole suite |
| trading mode | Whether an outlet trades `live` or `test`; test outlets stay out of every live count |
| crew member | A person who works shifts at an outlet and uses the staff app on their own phone; not a staff account (staff accounts run the command centre). An actor kind of its own, `crew`, so no staff gate admits one |
| sign-up link | A link a manager gives a new crew member, with its own sign-up PIN, to register; open for a set number of days |
| duty | One person's planned shift at an outlet: a business day, a start and an end, a role label. "Shift" is avoided: CONTEXT keeps it for a till shift |
| role label | A name the group gives a kind of duty (kitchen, counter), optionally tied to a KDS department |
| attendance | One clock-in and its clock-out, with the phone's reading and whether it was inside the outlet's radius |
| duty offer | A crew member's offer of their duty to a colleague; it becomes a duty swap once the colleague takes it and a manager approves |

Command and event names below are on the wire (stored events, station builds) and stay as they are (README rule 9).

## Feature `organisation`

### Commands

| Name | Meaning | Emits |
|---|---|---|
| `add host` | gives the group a web address of its own domain for its customer pages | `host added` |
| `bind station` | sets up a device at an outlet: a manager scans the device's QR onto a station, or a counter or voucher station signs in | `station bound` |
| `keep stream events aside` | keeps kiosk sales that do not fit the kiosk's outlet or trading out of the day's sales | `stream events kept aside`, `stream held back` |
| `name group` | names the group | `group named` |
| `remove host` | takes a web address away from the group | `host removed` |
| `rename station` | changes the name a device shows | `station renamed` |
| `resume held stream` | lets a kiosk's held-back sales reach the office again | `held stream resumed` |
| `reveal legal entity phone` | shows the owner a legal entity's whole contact number, and records that they saw it | `legal entity phone revealed` |
| `set brand` | adds a brand | `brand set` |
| `set group closing` | sets whether the group's managers close the day themselves or it closes itself at a set time | `group closing set` |
| `set legal entity` | adds a legal entity of the group, from the business day open now, or changes its registered name, SSM numbers, TIN, SST registration, MSIC code, business activity, contact number or address: a change applies from the business day open now, or, while an outlet trades under it on a business day still open, from the day after | `legal entity set` |
| `set market` | sets the country the group trades in | `market set` |
| `set media slot` | puts a picture in one of the business's picture places, or takes it out: every page that uses the place shows it | `media slot set` |
| `set outlet` | adds an outlet, in the group's country or another | `outlet set` |
| `set outlet closing` | sets one outlet's way of closing the day, or has it follow the group | `outlet closing set` |
| `set outlet legal entity` | says which legal entity an outlet trades under: its first from the outlet's business day open now, a change from its next | `outlet legal entity set` |
| `set station` | adds a station to an outlet's list, with its receipt letters, ready for a device to be scanned onto it | `station set` |
| `start series` | marks where a reset kiosk's old sales end | `series started` |
| `take series` | lets a device a manager scanned start selling | `series taken`, `series passed` |
| `unbind station` | cuts a lost or stolen device off its station at once: it can no longer sell or send its sales | `station unbound` |
| `set edition` | sets which parts of Makan the group runs: WMS alone, POS with KDS and CRM, or the whole suite | `edition set` |

### Events

| Name | Meaning |
|---|---|
| `brand set` | A brand was added |
| `group closing set` | The group's way of closing the day changed, from tomorrow's business day |
| `group named` | The group was named |
| `held stream resumed` | The kiosk's held-back sales reach the office again |
| `host added` | The group's customer pages open on its own web address |
| `host removed` | The web address no longer opens the group's pages |
| `legal entity phone revealed` | The owner saw a legal entity's whole contact number |
| `legal entity set` | A legal entity was added (from the business day open now) or changed (from the business day open now, or from the day after one still open at an outlet trading under it) |
| `market set` | The country the group trades in was set |
| `media slot set` | A picture place shows another picture, or none |
| `outlet closing set` | The outlet's way of closing the day changed, from tomorrow's business day |
| `outlet legal entity set` | The outlet trades under a legal entity: its first from the business day open now, a change from the next |
| `outlet set` | An outlet was added |
| `series passed` | The scan did not work: the device must be scanned again |
| `series started` | The reset kiosk started a new series of sales |
| `series taken` | The scanned device may sell |
| `station bound` | The device was set up at the outlet |
| `station renamed` | The device has a new name |
| `station set` | The station is on the outlet's list |
| `station unbound` | The device was cut off: it can no longer sell or send its sales |
| `stream events kept aside` | Kiosk sales were kept out of the day's sales |
| `stream held back` | The kiosk's sales are held back: too many did not fit today |
| `edition set` | The group runs other parts of Makan: what it does not run is refused and its pages are hidden |

### Projections

| Name | Meaning |
|---|---|
| `brands` | looks at the brands |
| `closings` | looks at how the group's and each outlet's days close, and since when |
| `group-name` | looks at the group's name |
| `held-streams` | looks at the kiosks whose sales are held back, and how many were kept aside today |
| `host-holders` | looks up which group a web address belongs to |
| `hosts` | looks at the group's own web addresses |
| `kept-aside-events` | looks at the kiosk sales kept out of the day's sales, with why and their money |
| `legal-entities` | looks at the group's legal entities: registered name, SSM numbers, TIN, SST registration, MSIC code, business activity, address and the contact number masked, and the day they apply from |
| `market` | looks at the country the group trades in |
| `market-in-use` | looks at whether the group has a brand yet, which fixes its country |
| `media-slots` | looks at the picture each picture place shows now |
| `outlet-legal-entities` | looks at each outlet's reporting hour and the legal entity it trades under, to date a legal entity's change |
| `outlets` | looks at the outlets |
| `pairing-holders` | looks up which group and station a scanned device QR belongs to |
| `ssm-number-holders` | looks at which legal entity holds each SSM number, in both its forms |
| `station-codes` | looks at the receipt letters each outlet's devices print |
| `station-logins` | looks at which kiosk each login belongs to, and until when an old one may send its sales |
| `stations` | looks at the devices at each outlet |
| `edition` | looks at which parts of Makan the group runs, and since when |

### Records

| Name | Meaning |
|---|---|
| `legal entity phone` | a legal entity's phone, kept apart from its record |

### Refusals

| Name | Refused by |
|---|---|
| `business day would move` | `set outlet` |
| `header photo given and removed` | `name group` |
| `host taken` | `add host` |
| `legal entity already recorded` | `set legal entity` |
| `legal entity in another market` | `set outlet legal entity` |
| `logo given and removed` | `name group`, `set brand` |
| `market already in use` | `set market` |
| `market already set` | `set market`, `set outlet` |
| `not held back` | `resume held stream` |
| `outside your outlets` | `bind station` |
| `pairing QR already used` | `bind station` |
| `pairing scan needed` | `bind station` |
| `reason missing` | `resume held stream`, `unbind station` |
| `series already taken` | `take series` |
| `square logo given and removed` | `name group`, `set brand` |
| `station code taken` | `bind station`, `set station` |
| `station in another outlet` | `bind station`, `rename station`, `set station`, `unbind station` |
| `station in another stock location` | `bind station`, `rename station`, `set station`, `unbind station` |
| `station not bound` | `take series` |
| `station not set` | `bind station` |
| `tin not valid` | `set legal entity` |
| `trading mode fixed` | `set outlet` |
| `unknown brand` | `set brand`, `set outlet` |
| `unknown host` | `remove host` |
| `unknown legal entity` | `reveal legal entity phone`, `set legal entity`, `set outlet legal entity` |
| `unknown outlet` | `bind station`, `set outlet`, `set outlet closing`, `set outlet legal entity` and 1 more |
| `unknown station` | `keep stream events aside`, `rename station`, `resume held stream`, `take series` and 1 more |

## Feature `staff`

### Commands

| Name | Meaning | Emits |
|---|---|---|
| `add first owner` | opens the group with its first owner | `staff added` |
| `add staff` | adds a staff account, as an owner, an operations manager, an outlet manager or a warehouse manager | `staff added`, `staff stock locations set` |
| `carry staff over` | records an account from before staff roles | `staff added`, `staff ended` |
| `end staff` | ends a staff account | `staff ended` |
| `reset staff password` | resets a staff account's password | `staff password reset` |
| `set staff outlets` | sets the outlets an outlet manager runs | `staff outlets set` |
| `set staff role` | changes a staff account's role | `staff role set`, `staff stock locations set` |
| `set staff stock locations` | sets the warehouses a warehouse manager holds | `staff stock locations set` |

### Events

| Name | Meaning |
|---|---|
| `staff added` | A staff account was added |
| `staff ended` | A staff account was ended |
| `staff outlets set` | An outlet manager's outlets changed |
| `staff password reset` | A staff account's password was reset |
| `staff role set` | A staff account's role changed |
| `staff stock locations set` | A warehouse manager's warehouses changed |

### Projections

| Name | Meaning |
|---|---|
| `staff-list` | looks at the staff accounts and their roles |
| `staff-owners` | looks at the group's owners |

### Refusals

| Name | Refused by |
|---|---|
| `account ended` | `end staff`, `reset staff password`, `set staff outlets`, `set staff role` and 1 more |
| `account exists` | `add first owner`, `add staff`, `carry staff over` |
| `group has an owner` | `add first owner` |
| `last owner` | `end staff`, `set staff role` |
| `no outlets` | `add staff`, `set staff outlets`, `set staff role` |
| `no stock locations` | `add staff`, `set staff role`, `set staff stock locations` |
| `not a warehouse manager` | `set staff stock locations` |
| `not an outlet manager` | `set staff outlets` |
| `operations manager holds every outlet` | `add staff`, `set staff role` |
| `outlets are for an outlet manager` | `add staff`, `set staff role` |
| `owner holds every outlet` | `add staff`, `set staff role` |
| `owner only` | `add staff`, `end staff`, `reset staff password`, `set staff outlets` and 2 more |
| `stock locations are for a warehouse manager` | `add staff`, `set staff role` |
| `unknown account` | `end staff`, `reset staff password`, `set staff outlets`, `set staff role` and 1 more |
| `unknown outlet` | `add staff`, `set staff outlets`, `set staff role` |

## Feature `crew`

### Commands

| Name | Meaning | Emits |
|---|---|---|
| `add crew sign-up link` | a manager opens a sign-up link for an outlet, with its sign-up PIN | `crew sign-up link added` |
| `end crew sign-up link` | a manager closes a sign-up link before it lapses | `crew sign-up link ended` |
| `register crew member` | a new crew member registers through a sign-up link with its PIN, their phone, name and own PIN; pending until approved | `crew member registered`, `crew sign-up pin rejected` |
| `admit crew member` | a manager admits a pending crew member, who may then sign in | `crew member admitted` |
| `decline crew member` | a manager declines a pending crew member; their details are erased | `crew member declined` |
| `end crew member` | a manager ends a crew member who left; sign-in and their pass stop at once | `crew member ended` |
| `sign in crew member` | a crew member signs in on their phone with phone and PIN, replacing their pass; an unknown phone, one not yet admitted and a wrong PIN all answer alike, with no event | `crew member signed in` |
| `unlock crew member` | a manager unlocks a crew member whose sign-in wrong PINs locked; their own PIN works again | `crew member unlocked` |

### Events

| Name | Meaning |
|---|---|
| `crew sign-up link added` | A sign-up link was opened for an outlet |
| `crew sign-up link ended` | A sign-up link was closed |
| `crew sign-up pin rejected` | A wrong sign-up PIN was tried on a sign-up link |
| `crew member registered` | A crew member registered and waits for a manager |
| `crew member admitted` | A crew member was admitted and may sign in |
| `crew member declined` | A pending crew member was declined |
| `crew member ended` | A crew member was ended; their sign-in stopped |
| `crew member signed in` | A crew member signed in on a phone |
| `crew member unlocked` | A manager unlocked a crew member's sign-in after wrong PINs |

### Projections

| Name | Meaning |
|---|---|
| `crew-sign-up-links` | looks at an outlet's sign-up links, open, ended or locked, and the wrong sign-up PINs tried on each |
| `crew-members` | looks at an outlet's crew members and their status (pending, admitted, declined, ended) |
| `crew-colleagues` | looks at which outlet each approved crew member works at; a crew member reads their own outlet's rows, with each colleague's name and never their phone |

### Records

| Name | Meaning |
|---|---|
| `crew sign-up link` | a sign-up link's hashed token and hashed PIN |
| `crew member` | a crew member's phone, name, hashed PIN and wrong PINs since their last sign-in, kept beside the events because an event would tell whoever typed the phone whose it is |
| `crew pass` | the hash of a crew member's current pass, replaced at each sign-in and erased when they are ended |

### Refusals

| Name | Refused by |
|---|---|
| `crew member already admitted` | `admit crew member` |
| `crew member already decided` | `decline crew member` |
| `crew member ended` | `admit crew member`, `end crew member`, `unlock crew member` |
| `crew member not locked` | `unlock crew member` |
| `phone taken` | `register crew member` |
| `pin missing` | `add crew sign-up link`, `register crew member` |
| `pin locked` | `register crew member`, `sign in crew member` |
| `sign-up link already added` | `add crew sign-up link` |
| `sign-up link ended` | `end crew sign-up link`, `register crew member` |
| `unknown crew member` | `admit crew member`, `decline crew member`, `end crew member`, `unlock crew member` |
| `unknown outlet` | `add crew sign-up link` |
| `unknown sign-up link` | `end crew sign-up link`, `register crew member` |

## Feature `roster`

### Commands

| Name | Meaning | Emits |
|---|---|---|
| `set roster settings` | sets the group's grace minutes, role labels, leave kinds, the most days one leave request may cover, and the correction reasons a manager picks from | `roster settings set` |
| `set clock-in place` | sets an outlet's point on the map and the radius a clock-in counts as here | `clock-in place set` |
| `add duty` | plans a draft duty for a crew member at an outlet | `duty added` |
| `change duty` | changes a duty's person, times or role label; open offers of it lapse | `duty changed`, `duty offer lapsed` |
| `end duty` | takes a duty off the roster; open offers of it lapse | `duty ended`, `duty offer lapsed` |
| `publish roster` | publishes an outlet's draft duties between two business days, so crew see them | `duty published` |
| `clock in` | a crew member clocks in on their phone, for a duty or unplanned | `clocked in` |
| `clock out` | a crew member clocks out on their phone | `clocked out` |
| `correct attendance` | a manager corrects an attendance's times with one of the group's correction reasons and an optional explanation, kept in the `attendance explanation` record; the times first recorded stay, and an earlier correction's explanation is erased | `attendance explanation erased`, `attendance corrected` |
| `ask for leave` | a crew member asks for leave of a kind, between two business days | `leave asked` |
| `grant leave` | a manager grants a leave request; the crew member's duties on those days become uncovered and their open offers lapse | `leave granted`, `duty uncovered`, `duty offer lapsed` |
| `decline leave` | a manager declines a leave request | `leave declined` |
| `offer duty` | a crew member offers their duty to a colleague | `duty offered` |
| `take duty offer` | the colleague takes a duty offer; it waits for a manager | `duty offer taken` |
| `decline duty offer` | the colleague declines a duty offer | `duty offer declined` |
| `withdraw duty offer` | the crew member takes back their offer before it is answered | `duty offer withdrawn` |
| `approve duty swap` | a manager approves a taken offer, if the duty is still as offered; the duty moves to the colleague and its other open offers lapse | `duty swapped`, `duty offer lapsed` |
| `decline duty swap` | a manager declines a taken offer; the duty stays | `duty swap declined` |
| `reveal leave reason` | a manager reads the reason given on a leave request, recorded as read | `leave reason revealed` |
| `erase leave reason` | a manager erases the reason given on a leave request | `leave reason erased` |
| `reveal attendance explanation` | a manager reads the explanation given for an attendance's correction, recorded as read | `attendance explanation revealed` |
| `erase attendance explanation` | a manager erases the explanation given for an attendance's correction; the correction and its reason stay | `attendance explanation erased` |
| `uncover ended crew member` | the system takes an ended crew member off their duties from that business day on and lapses their open offers | `duty uncovered`, `duty offer lapsed` |

### Events

| Name | Meaning |
|---|---|
| `roster settings set` | The group's roster settings changed, correction reasons included |
| `clock-in place set` | An outlet's clock-in point and radius changed |
| `duty added` | A draft duty was planned |
| `duty changed` | A duty changed |
| `duty ended` | A duty was taken off the roster |
| `duty published` | A draft duty was published to crew |
| `clocked in` | A crew member clocked in, with minutes late and their place (here, away, no reading, no place set) |
| `clocked out` | A crew member clocked out |
| `attendance corrected` | A manager corrected an attendance's times, with a correction reason and whether an explanation was given (the explanation is in the `attendance explanation` record) |
| `leave asked` | A crew member asked for leave |
| `leave granted` | A leave request was granted |
| `leave declined` | A leave request was declined |
| `duty offered` | A duty was offered to a colleague |
| `duty offer taken` | A duty offer was taken |
| `duty offer declined` | A duty offer was declined |
| `duty offer withdrawn` | A duty offer was taken back |
| `duty swapped` | A duty moved to a colleague |
| `duty swap declined` | A manager declined a duty swap |
| `duty uncovered` | A duty's crew member is away from it, on granted leave or ended, so no one covers it |
| `duty offer lapsed` | A duty offer stopped standing because its duty changed, ended, was uncovered or moved to someone else |
| `leave reason revealed` | A manager read the reason given on a leave request |
| `leave reason erased` | The reason given on a leave request was erased |
| `attendance explanation revealed` | A manager read the explanation given for an attendance's correction |
| `attendance explanation erased` | The explanation given for an attendance's correction was erased, by a manager or by a later correction |

### Projections

| Name | Meaning |
|---|---|
| `roster-settings` | looks at the group's grace minutes, role labels, leave kinds and correction reasons |
| `clock-in-places` | looks at each outlet's clock-in point and radius |
| `duties` | looks at every duty, draft or published, for managers |
| `crew-duties` | looks at a crew member's published duties |
| `roster-drafts` | looks at an outlet's draft duties waiting to be published |
| `attendance` | looks at clock-ins and clock-outs, with corrections beside the first times: the correction reason and whether an explanation is held |
| `crew-on-duty` | looks at who is clocked in at an outlet now |
| `leave-requests` | looks at leave requests and their answers |
| `duty-offers` | looks at the duty offers a crew member made |
| `duty-offers-received` | looks at the duty offers made to a crew member |
| `offered-duties` | looks at the day, times and role of each duty a colleague offered a crew member, while the offer stands |
| `open-rosters` | looks at an outlet's duties not yet worked and its open duty offers, for clearing them when plans change |

### Records

| Name | Meaning |
|---|---|
| `leave reason` | the reason a crew member gave on a leave request, in their own words, kept apart from its events until erased |
| `attendance explanation` | the explanation a manager gave for an attendance correction, in their own words, kept apart from its events until erased |

### Refusals

| Name | Refused by |
|---|---|
| `another outlet` | `ask for leave`, `clock in` |
| `attendance already clocked out` | `clock out` |
| `attendance already recorded` | `clock in` |
| `clock-out before clock-in` | `correct attendance` |
| `correction reason named twice` | `set roster settings` |
| `crew member already clocked in` | `clock in` |
| `crew member not admitted` | `ask for leave`, `clock in` |
| `crew member not ended` | `uncover ended crew member` |
| `days out of order` | `ask for leave`, `publish roster` |
| `duty already added` | `add duty` |
| `duty ended` | `change duty`, `end duty` |
| `duty offer already answered` | `take duty offer`, `decline duty offer`, `withdraw duty offer` |
| `duty offer already made` | `offer duty` |
| `duty offer not taken` | `approve duty swap`, `decline duty swap` |
| `leave already asked` | `ask for leave` |
| `leave already decided` | `grant leave`, `decline leave` |
| `leave kind named twice` | `set roster settings` |
| `no attendance explanation` | `reveal attendance explanation`, `erase attendance explanation` |
| `no draft duties` | `publish roster` |
| `no leave reason` | `reveal leave reason`, `erase leave reason` |
| `offered duty changed` | `take duty offer`, `approve duty swap` |
| `role label named twice` | `set roster settings` |
| `same crew member` | `offer duty` |
| `too many days` | `ask for leave`, `publish roster` |
| `unknown attendance` | `clock out`, `correct attendance`, `reveal attendance explanation`, `erase attendance explanation` |
| `unknown correction reason` | `correct attendance` |
| `unknown crew member` | `add duty`, `change duty`, `offer duty`, `uncover ended crew member` |
| `unknown duty` | `change duty`, `clock in`, `end duty`, `offer duty` |
| `unknown duty offer` | `take duty offer`, `approve duty swap`, `decline duty offer`, `decline duty swap`, `withdraw duty offer` |
| `unknown leave` | `grant leave`, `decline leave`, `reveal leave reason`, `erase leave reason` |
| `unknown leave kind` | `ask for leave` |
| `unknown outlet` | `add duty`, `clock in`, `set clock-in place` |
| `unknown role label` | `add duty`, `change duty` |
