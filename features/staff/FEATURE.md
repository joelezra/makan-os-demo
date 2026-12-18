# staff

Who signs in to the command center and what each may reach. The spec is
fnb-pos `docs/spec/staff-roles.md` (approved, fnb-pos #57). Two roles sign
in: an **owner** holds the whole group, every outlet of it, every setting and
the staff themselves; an **outlet manager** holds the outlets an owner gave
them and sees nothing of the others. Cashiers do not sign in to the command
center.

**Status: built.** The recipes prove the four `staff.*` journeys, each a
journey. The runtime reads an account's access from the staff list on every
request (R11), restamps the actor's role from it, and gates each command and
list before `decide`. Migration 16 made every `manager` account an owner and
ended every `cashier`, and marked each account it held; the cloud's next start
records each marked one in the staff list by the system actor `migration`
(packages/cloud/src/auth/carry-staff-over.ts).
A group's first owner is added once with the ops token (`add first owner`,
docs/deploy.md).

- **Roles and their scope.** `@makan/contracts` staff-access.ts: `AccountRole`
  (`owner | outlet-manager`, no `manager`, R2) and `StaffAccess`, one member
  per role with the scope it holds (an outlet manager's `outletIds`), so a role
  added later brings its own scope without widening another. The session
  answers `StaffSession`, read on every request (R11).
- **One gate for commands and lists.** `StaffGate` says who may issue a
  command (owner only by default, R5) and, for one an outlet manager may
  issue, where its outlet is (`CommandOutlet`: the envelope, a body field,
  the station the request comes through for the counter commands, or
  shared). An outlet the runtime cannot resolve refuses an outlet manager
  (`NamedOutlet`): the gate fails closed. `OutletManagerRead` says how an outlet manager reads a list: all,
  one record by key, or the rows of their outlets by a field. The gates run
  before `decide` and refuse `owner only`, `not allowed` or `outside your
  outlets`, emitting nothing.
- **Staff changes are events** (R12): `staff added`, `staff role set`, `staff
  outlets set`, `staff password reset`, `staff ended`, group scope, the actor
  naming the owner or the system actor who made the change, never an email or
  a password. The credentials stay in `staff_accounts`: on an add the account
  route writes them, then issues the command, and takes them back if it is
  refused; a reset hands the new hash to the runtime with the command, never
  logged. The staff list is their one writer of role and end: the runtime
  keeps each account's row in step in the transaction that folds the event,
  writes a reset's new hash there, and ends its sessions on a reset or an
  end. A reset without its hash is an error before anything is appended.
- **The shells name no staff command.** The registry's staff list carries the
  commands sign-in issues (`commands`: add, first owner, reset password, carry
  over), so the cloud and the CLI read them there.
- **Isolation is the core proof.** The recipes named `isolation: ...` and the
  `isolation` cases of cloud/tests/staff-roles.test.ts hold that one outlet's
  manager never reads or changes another outlet's data; the migration's cases
  are packages/cloud/tests/staff-roles.test.ts.

Names: the spec's `staff account added` and `staff account ended` are `staff
added` and `staff ended` here, because CONTEXT.md avoids "account" (F07). The
feature is named `staff`, as the fnb-pos journeys are. `staff` is also an
actor kind, so F04 finds this feature by its declared names and by `staff` as
a `/`-delimited path segment (a route), never by the bare kind or the word
in prose, which name the actor kind. The CLI's `staff` group holds both this feature's commands
and the sign-in accounts' `pos staff add` and `pos staff set-password`.
