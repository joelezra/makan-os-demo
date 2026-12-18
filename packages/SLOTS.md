# Package slots not built in week 1

Named so the layout is final from the first commit and the boundary lint can
already refer to them. Each is an empty directory until its week.

| Slot | What it will hold | Week |
| --- | --- | --- |
| `packages/station` | The React Native app; the unattended, KDS and collection board kinds; `defineStationKind` compositions (ADR 0007) | 3 spike, 5 build |
| `packages/hardware-android` | Kotlin: scale serial, the scanner's key catcher, printer, LAN listener, lock task | 3 spike |
| `packages/support` | Station side of support and updates | 5 onward |
| `packages/plugins` | Plugin host and cloud plugins (ADR 0008) | 7 |
| `packages/manager` | Manager console and actions | 5 to 8 |
| `packages/cashier` | Cashier station kind; no core package may import it | After opening |

The boundary rule `no-core-imports-cashier` in `tools/boundaries` is live
from day one even though the folder is empty.
