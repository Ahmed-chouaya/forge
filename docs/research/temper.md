# Temper: forge's own plan-and-review method (research and proposal)

Author: Ahmed Chouaya (with Claude) · Status: Research, not approved · Date: 2026-11-27 · Branch: `forge-review-method`

Name **Temper** (tempering makes steel tough by heating it and then testing it). A **Spark** is a fresh reviewer: sparks fly when the metal is struck and show its flaws. Names approved by the owner on
2026-11-27: Temper, Smith, Spark, Judge, and the lens names below.

## In one paragraph

One agent holds the whole context and writes the plan: the **Smith**. Fresh agents that have never seen the
conversation review it, each with one lens and one written standard: the **Sparks**. A third fresh agent, the
**Judge**, settles any finding the Smith disputes, so the author never grades its own work. After the build, fresh
Sparks review the diff too. Forge runs all of it: it stores every step, enforces the order and the caps, and
blocks a merge that skipped review. Repeated findings become `forge check` rules, so review cost goes down over
time. That last step links the method to forge's ratchet.

## What we copy (the architecture)

The method we studied gets these things right. Temper keeps all of them, in our own words:

1. **Two kinds of memory.** The author has full context and filters findings. Reviewers get only the document, the
   files it links to and their standard, so they spot what the author takes for granted. If no fresh agent can be
   started, there is no review ("a review in your own context is not a review").
2. **Read-only reviewers with lenses.** Eight lenses, each with a clear job:

   | Lens (our name) | Asks |
   |---|---|
   | Scope | Is this the smallest thing that solves the root problem? Does the codebase already have it? |
   | Newcomer | Can someone who doesn't know the project explain back what this proposes? If they can't paraphrase it, that is a blocker. |
   | Critic | Unsupported assumptions, risks (scale, security, failure, operations), missing alternatives. |
   | Shape | Required sections present, headings, links, Markdown. |
   | Plain words | Hype, jargon, filler, uncalibrated claims (drop / narrow / move each caveat). |
   | Builder | Could I code this first time without making a design decision? Exact files, signatures, tests. |
   | Fact check | Does every claim about the code match the code? Saying the opposite of the code is a blocker. A file the plan proposes to create is not a finding. |
   | Inventor | Is a trade-off being accepted as a law when a known pattern removes it? Advisory only. |

3. **Staged review of a design**, in this fixed order: Scope + Inventor on the whole document, then Newcomer
   (document only, no extra files), then Critic + Shape + Plain words on the spec part, then Scope again (did review
   make it bigger?), then Builder + Fact check + Plain words on the implementation part. The split is the
   `## Detailed Implementation Plan` heading.
4. **Resolve with four answers:** fix it, contest it (with proof the reviewer could have read), escalate it (the
   proof exists only outside the files, so the owner decides), or decline it (a nit). "This was intentional" is not
   proof. A Newcomer gap can never be contested.
5. **Loop rules:** a finding that was contested stays settled, while a fixed finding that comes back is reopened. A
   round is clean when no blocker or major finding is left open. A reviewer that failed counts as *not run*, never as
   *no findings*. Churn (a new finding that undoing a fix would solve) stops the loop. One re-review per stage.
6. **Two sizes.** Full (design document + staged review) for new features and changes across components. Lite
   (checklist, a spec check when it touches 2+ production files, concurrency, a public API or an unverified fact,
   build, diff review) for the rest. The diff review sees *every* change since a recorded starting commit,
   including untracked files. If coverage is incomplete, there is no pass.
7. **Drift check:** compare approved designs with the code and report where they differ.
8. **The draft is checked against its brief.** This is the one check a fresh reviewer cannot do.

## What we change (why our version is better inside forge)

The original is **prompt text only**: nothing runs the stages, counts rounds, stores state or blocks a skipped step.
Every gate waits for a human typing in chat, so a 24/7 run stops at the first gate and loses its state on a restart.
Reviewers return prose with no verdict. Raw reviewer output is also mostly noise: the method's own author reports
about 30% of critic suggestions are worth acting on, and the one independent study of a commercial reviewer found 36%
accepted. Temper fixes this in forge's style: **method in code, content in files.**

| # | Change | Why (evidence → `.egm/temper-research/research.md`) |
|---|---|---|
| 1 | **Forge runs the state machine.** Each run is a JSON file in `~/.forge/app/reviews/<id>.json`: stage, round, findings, settled list, caps, jobs, spend. Forge enforces the order, the caps and the verdict. The prompts only hold lenses and standards. | Nothing can skip a stage. A restart resumes where the run stopped. |
| 2 | **Structured findings.** Every Spark ends with a `forge-review` JSON block (parsed by the existing `read_block`): id, lens, severity (blocker/major/minor/nit), where, claim, evidence (file, lines, quote), suggested fix, and a `check_candidate` saying which deterministic check would catch it. | Dedup, verification, metrics and rule promotion all need it. |
| 3 | **Verification before the author sees anything.** (a) Code check: the quoted lines must exist (string match, free). (b) A fresh Judge tries to *disprove* each surviving blocker/major. Only confirmed findings reach the Smith. | The two reviewers that report the best precision (Anthropic, Cursor) both work this way. The quote check removes made-up citations for free. |
| 4 | **Contests go to the Judge, never back to the reviewer.** Asked "are you sure?", models flip answers 46% of the time, so the author could talk a reviewer out of a correct finding. The Judge sees only the finding, the author's proof and the code. | Removes the original's weak spot: the author judging its own contests, and a bad contest then staying settled. |
| 5 | **Gates become Needs-you items, not idle turns.** Escalations that are architectural become a team `Decision`. Everything else is settled by the Judge or listed as open in the report. | The owner is CEO and sees only architecture. |
| 6 | **Risk tiers decided by code before any money is spent.** Skip (docs only, lockfiles, fully covered by checks), lite (small, one component), full (new feature, cross-component). Some paths always count as full: auth, secrets, migrations, `forge.json`, the gate, anything in `OWNED_BY_OWNER`. Paths are configurable per repo. | At 11,000 PRs a month, $20 per review is $220k. Small diffs rarely have findings (Anthropic: 31% of PRs under 50 lines, 0.5 findings on average). |
| 7 | **Reviewer model is a setting** (new `reviewer` and `judge` roles in `Models`). **Owner decision: by default they use the same model as the author.** A different model is used only when the owner picks one in settings. With the same model, forge shuffles the input order. | Judges favour their own model's text, so a different model adds independence. The owner keeps the cost choice. |
| 8 | **Ledger and precision per lens.** Each finding's fate (refuted, fixed, contest upheld or overturned, and later whether the merged code was reverted) goes to a log per repo. A monthly table per lens × model × stage. Lenses that stay low get retuned or turned off. | Feedback-driven suppression took Google's AutoCommenter acceptance above 80%. |
| 9 | **Repeated findings become rules (the ratchet link).** Confirmed findings that cluster (same category and check candidate, 3 times across 2+ tasks) appear in the existing **Rule ideas** screen (`web/src/views/RuleIdeas.tsx`) next to the owner's corrections. "Make it a rule" starts the existing `rule` job. Once the rule exists, the lens prompt says "covered by `<check>`, do not report". | This is poteto's method: corrections become deterministic checks. Tessl and Bugbot do the same. |
| 10 | **Checks and evidence first, model review last.** Gate order: `forge check` → `forge verify` with evidence → verified review → merge. Review never replaces the gate. | METR: about half of SWE-bench-passing PRs would not be merged by maintainers. poteto's revert rate comes from checks and verification. |
| 11 | **Re-review only what changed.** Cache findings by hash of section/hunk + lens + model. After a fix round, re-run only the changed sections, plus Scope on what was added. | Cheaper. Enforces the one-re-review cap without counting by hand. |
| 12 | **Drift check on every merge**, limited to approved designs that name a touched file. A plain check (named files and symbols still exist) runs before the model. Files a merge touched that the plan never listed are flagged as scope creep. | Small and continuous instead of a weekly report. |
| 13 | **Spec size check.** Scope flags a spec longer than its change warrants. Lite is the default for agent tasks. | Spec-driven tools are criticised for 2,577 lines of Markdown for 689 lines of code. |
| 14 | **Hard caps in code:** dollars per tier per run, a daily repo cap (existing), a reviewer count per run, no unbounded swarms. When a cap is hit the task waits. It never merges with review silently skipped. | The original's bootstrap and its double reviewer runs have no budget. |

## How it fits forge (hook points, all reuse)

Details with line numbers: `.egm/temper-research/forge-map.md`.

- **One engine, in the app** (`app/src/temper.rs`, new). Reviewers are `Jobs::start_agent` with `read_only`, no
  `resume` (so a fresh context comes free), and a `max_usd` cap: the same shape as research jobs
  (`orchestrator.rs:200`). Claude Code and OpenCode both work through `runtime.rs`, so models stay switchable.
- **Content per repo, owned by the owner:** `.forge/review/lenses/*.md`, `.forge/review/standards/*.md`, plus stage,
  tier and path config in `forge.json` (`review`). Add `.forge/review/**` to `OWNED_BY_OWNER` (`src/gate.ts:13`) so
  agents cannot rewrite their own reviewers. Forge ships a default preset that is copied in once ("yours to edit").
  Nothing is hard-coded in the Rust prompts.
- **Owner switch:** `method.review` (off / lite / full), added in `Method`/`DEFAULT_METHOD`, `store::method`,
  `store::set_method` and the Method screen. Agents already cannot change `method` (`gate.ts:75`).
- **Team, diff review:** in the verifier's PASS branch (`team.rs:1409`), before Merging. Fail → the existing
  `reject(.., "reviewer", ..)`: feedback, retries and stuck-to-lead come for free. The verdict timeline already
  shows any `by`.
- **Team, plan review:** right after `apply_plan` (`team.rs:1328`). Workers are held while it is open (guard at
  `team.rs:1494`). Forge renders the plan to Markdown for the Sparks (the lead is read-only). Confirmed findings
  go into the next `lead_prompt` the way `health` does today. The lead answers with its normal plan plus a
  `contest` list.
- **The owner's own sessions (like this one), "inside forge by default":** a thin `forge review <doc>` CLI and a
  `temper` skill call the app's API (`POST /api/reviews`), so Claude Code and Codex sessions use the same engine,
  the same lenses and the same ledger instead of a plugin. CLAUDE.md and AGENTS.md then point at it.
- **Reports** are stored under `~/.forge/app/`, never in the repo (agents could edit a committed report). They show
  on the task timeline, in a Reviews tab, and in Needs you. Any new screen part needs an owner-approved Pyre mockup
  first.
- **Pitfalls to handle:** job-kind suffix filters that treat any non-verifier job as a worker run (`team.rs:957`,
  `:1184`), `AGENT_KINDS` slot counting, team spend summing, struct literals, `recover()`/`doctor` for any new state.

## The full line (agreed with the owner, 2026-11-27)

Every idea moves through one line, and small ideas skip the early stations. Code decides the size, so sizing costs
nothing:

```
Idea → Explore → Design → Check design → Plan → Build → Check code → Gate → Merge → Drift check
       (brief)   (doc)    (5 stages)     (lead) (workers) (verifier +  (checks +
                                                           fresh diff   evidence)
                                                           review)
```

- **Idea** comes from the owner, from the orchestrator's suggestions, from Rule ideas or from a drift report.
- **Explore:** 7 fresh lenses attack the idea. The result is a short brief (goals, non-goals, rejected options and
  why).
- **Design:** a writer agent turns the brief into a design document. Real forks (several defensible answers) are
  pulled out as decisions.
- **Check design / Check code:** as described above. Judge, caps and saved state are all run by forge.
- **After merge:** drift check, rule promotion, hit rate per lens. Bootstrap writes folder READMEs once per repo,
  then refreshes only the folders a merge touched (capped; it helps small models most).
- **24/7:** the orchestrator keeps the backlog moving through Explore → Design → Check while teams build. Design
  agents are read-only and capped, so they don't take worker slots.

## Modes: a dial, not separate systems

The same line always runs. The mode only changes who answers the questions. It is set per repo, with an override
per idea.

| Mode | Explore and Design | Real decisions |
|---|---|---|
| With me | The owner brainstorms in chat and approves each design section | Owner chooses |
| **Decisions only (default)** | Agents | Cards with up to 3 options and their trade-offs, in Needs you |
| Autonomous | Agents | The agent picks and records the choice, the rejected options and why. The owner can overturn it later |

Risky areas (auth, secrets, data, payments, the gate, `OWNED_BY_OWNER`) always fall back to Decisions only.
Agents never chat freely: author, fresh reviewers and Judge, all written down and capped. In Autonomous, the
orchestrator answers clarifying questions only from written sources (brief, past decisions, backlog). Anything else
becomes a question for the owner or a **marked assumption** that the reviewers check.

## Build order (agreed)

1. **Check code:** a fresh diff review before merge, by tier, with a `reviewer` model role.
2. **Check design + engine** (state file, structured findings, quote check, Judge), plus `forge review` and the
   skill for the owner's own sessions. It replaces the plugin in CLAUDE.md.
3. **Explore + Design** in the orchestrator, with the three modes.
4. **Drift check + rule promotion + hit rate per lens.**
5. **Bootstrap.**

Each step gets its own design document in `docs/designs/` and a full fresh-context review before it is built
(CLAUDE.md).

## Usage budget: share of the weekly Claude limit instead of dollars (owner request)

The owner wants forge's agents limited by the Claude Code subscription's weekly usage, not by dollars. Example: the
setting is 50%, so when the week is 50% used, forge starts no new Claude Code agent until the weekly window resets.

- **Data exists (tested 2026-11-27, Claude Code 2.1.332):** with `--output-format stream-json`, every run emits
  `{"type":"rate_limit_event","rate_limit_info":{…,"unifiedWindows":{"five_hour":{"utilization":0.01,"resetsAt":…},
  "seven_day":{"utilization":0.45,"resetsAt":…}}}}`. `parse_agent_line` (`app/src/jobs.rs`) can store the latest
  value. When no agent has run for a while, forge knows the reset time and can make one tiny probe call after it.
- **Rule:** when `seven_day.utilization` ≥ the owner's share, no new Claude Code agent starts. Teams pause with the
  real reason ("weekly share used, resumes Tue 14:00") and resume by themselves after `resetsAt`. Running agents
  finish their current task. The same idea can cover the 5-hour window.
- **Note:** the number is for the whole account. The owner's own Claude Code sessions count too, so if the owner uses
  30% of the week personally, a 50% share leaves forge 20%.
- **Dollars:** keep a dollar cap only for pay-per-use providers (API keys, OpenCode providers), which report no
  weekly window.
- **Risk:** this field is undocumented and could change in a Claude Code update. If it disappears, forge must say so
  and fall back to a safe default, never run unlimited.
- Size: a small change (lite path), independent of Temper. It can be built first.

## Decisions for the owner

Decided 2026-11-27: the names above; reviewer and Judge use the author's model unless the owner sets another in
settings; the three modes with Decisions only as default; the build order.

Still open:

None for the usage budget: default share 50% (decided 2026-11-27); running agents finish their current task.

## Not checked / honest limits

- Nothing was built or run. This is a reading of the original plugin (v0.1.1), forge's code and public sources.
- Most industry numbers are reported by the vendors themselves, and they measure different things. The only
  independent number (36% accepted) is far below what vendors claim. Several sources were read second-hand (noted
  in the research file), including poteto's 0.5% figure.
- Whether plan review catches anything diff review would not is unknown for agent-run tasks. The ledger (step 4)
  is how we find out, and spec review should shrink if it doesn't pay off.
- Licence: the original is Apache-2.0. Copying its architecture and ideas needs no credit. Its prompt text is not
  copied: all lenses and standards will be written fresh.
