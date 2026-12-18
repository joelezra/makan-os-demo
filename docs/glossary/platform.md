# Platform

Product tooling that is not the business's: the feedback inbox testers use.

Command and event names below are on the wire (stored events, station builds) and stay as they are (README rule 9).

## Feature `feedback`

### Commands

| Name | Meaning | Emits |
|---|---|---|
| `add feedback tester` | names a tester | `feedback tester added` |
| `change feedback status` | moves an item on | `feedback status changed` |
| `give feedback` | sends feedback from a screen | `feedback given` |
| `mark feedback sent to github` | records the GitHub issue | `feedback sent to github`, `feedback github issue not opened` |
| `remove feedback tester` | takes a tester off | `feedback tester removed` |
| `reply to feedback` | answers an item | `feedback replied` |
| `send feedback to github` | sends an item to GitHub | `feedback github issue requested` |
| `set feedback toolkit` | chooses who sees the toolkit | `feedback toolkit set` |

### Events

| Name | Meaning |
|---|---|
| `feedback github issue not opened` | No GitHub issue opened |
| `feedback github issue requested` | A GitHub issue was asked for |
| `feedback given` | Feedback arrived |
| `feedback replied` | An item got an answer |
| `feedback sent to github` | The GitHub issue opened |
| `feedback status changed` | An item moved on |
| `feedback tester added` | A tester was named |
| `feedback tester removed` | A tester was taken off |
| `feedback toolkit set` | The toolkit switch changed |

### Projections

| Name | Meaning |
|---|---|
| `feedback-inbox` | reads the inbox |
| `feedback-switch` | reads who sees the toolkit |
| `my-feedback` | reads their own feedback |

### Refusals

| Name | Refused by |
|---|---|
| `already a tester` | `add feedback tester` |
| `already on github` | `send feedback to github` |
| `feedback toolkit off` | `give feedback` |
| `github issue requested` | `send feedback to github` |
| `no such feedback` | `change feedback status`, `mark feedback sent to github`, `reply to feedback`, `send feedback to github`; older form of `unknown feedback` |
| `not a tester` | `remove feedback tester` |
| `status unchanged` | `change feedback status` |
