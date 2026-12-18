---
name: pr-flow
description: How a makan-os change goes from branch to merge, with the three-review-round limit. Use whenever you are about to commit, push or raise a pull request. (The user-level `pr` skill is the PR body template; this one is the flow around it.)
---

# From branch to merge

The why is in `NOTES.md`; the gate's mechanics are in `AGENTS.md` ("Raise a
pull request", V12).

1. **Branch** from `integration`. New PRs target `integration` by default;
   only Joel's promotions go to main. Never commit to main.
2. **Verify** (`.claude/skills/verify/SKILL.md`) and keep the logs, each
   starting with its commit sha.
3. **Commit.** No Claude co-author line (Joel's settings and git hook already
   refuse one).
4. **Raise the PR into `integration`**: push and open it, with no no-mistakes
   run and no attestation. It moves on CI's `check` alone, so keep going
   without waiting on Joel. Only Joel's promotion of integration to main goes
   through the gate (`no-mistakes axi run --skip test,document,lint --intent
   "<what Joel asked for>"`, judged by the required `attestation` check, V12).
5. **Open the PR body with the merge danger**: `Merge Danger: one-way door`
   (hard to undo: data, money, a migration, a deploy) or `Merge Danger:
   two-way door` (easy to revert).
6. **Three review rounds, at most**, counting every review of this PR, the
   no-mistakes review included, across all runs. After the third, if it is
   still not clean, stop: no fourth run. Report to Joel each open finding and
   why it was not fixed. `.no-mistakes.yaml` caps one run at the same three
   (`review.max_fix_rounds: 2`), and pstack's babysit stops at three as well.
7. **Joel before merge** for anything touching money, stock, prices, prizes or
   a product journey: say so at the top of the PR and in your report.
8. **Merging** follows the board's merge gate (`CLAUDE.local.md`). Never merge
   your own PR, approve your own finding, or override or skip a step at a gate.
