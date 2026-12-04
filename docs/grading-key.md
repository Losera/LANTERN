# The frozen grading key contract

Status: **DECIDED by the lead on December 2, 2026**, landed December 3, for
[issue 74](https://github.com/Losera/LANTERN/issues/74). This document is the
contract. It is not an implementation: `parsing.grade` still refuses, and
[issue 89](https://github.com/Losera/LANTERN/issues/89) implements this contract and
promotes the seam. **No grading key in this repository is approved for use.**

Deciding the contract and approving a key are separate acts. This document settles the
format, the location, the access path, and what a requirement-level verdict means.
Approving a key for a particular case is a later, per-case decision recorded in that
key's own approval record.

Where this document and [evaluation](evaluation.md) disagree, evaluation.md wins, as
[proposed formats](contracts.md) requires. Every divergence from it is named as a
divergence below rather than left for a reader to discover.

## Why a contract had to come first

LANTERN claims that a correction reduces avoidable sensitivity *without harming accuracy
or requirement satisfaction*. The second clause has never been measured. `correctness`
is `unknown` on all 20 retained pilot attempts, [analysis](../runner/analysis.py) derives
the framing effect from option choice alone, and
[`parsing.grade`](../runner/parsing.py) refuses because
[evaluation](evaluation.md#reproducible-correctness-grading) requires a frozen key that
does not exist.

The signature `grade(decision, case)` could in principle have loaded a key from disk by
`case.id`, so the objection was never reachability. It was auditability: an implicit load
leaves no record at the call site of which key graded which attempt, and a key is the one
input whose substitution silently changes a correctness column in an append-only dataset.

## 1. The artifact and where it lives

A key is one JSON document per case. Its top-level fields are exactly:

| Field | Meaning |
| --- | --- |
| `format` | the literal `lantern.grading.key` |
| `schema_version` | `0`, unstable under [proposed formats](contracts.md) |
| `case_id` | the case document's `id`, which the key grades |
| `rubric_id` | the case's `rubric.id`, recorded so a rubric change is visible |
| `status` | exactly `DRAFT` or `APPROVED`, compared by exact string equality |
| `note` | optional, non-normative prose for a human reader |
| `requirements` | one entry per rubric requirement, in section 3's shape |

`status` is a closed two-value enum deliberately. A free-text status invites a substring
test, and a substring test accepts `NOT APPROVED` and `FORMAT_EXERCISE — not approved` as
approved. No other value is legal, and an unrecognized value is a configuration error.

```text
fixtures/keys/<case-id>.key.json        the frozen key
fixtures/keys/<case-id>.approval.md     the approval record, required only when
                                        status is APPROVED, and then non-empty
```

`<case-id>` is the case document's `id`, not its rubric `id`; the two differ in the
existing fixture. The key binds on the case because its predicates name option IDs and
evidence IDs, which belong to the case: two cases sharing one rubric could not share one
key. This supersedes the `fixtures/keys/<rubric-id>.json` form proposed in the
[measurement handoff](measurement-handoff.md), for that reason.

Approval is recorded in the companion `.approval.md` file, not inside the key. The key
carries only `status`, so there is one source of truth for approval and the key's own
hash does not change when an approval record is written.

The approval record must name the **sha256 of the key file it approves**, and must be
dated. Without the hash it approves nothing in particular: a non-empty record sitting
beside a later-edited key would satisfy a presence check while attesting to bytes that no
longer exist. Grading refuses on a missing or mismatched hash, per section 5.

**What the Alpha path must change.** [`alpha_batch.prepare`](../runner/alpha_batch.py)
already refuses an empty or symlinked key, copies it into the run's frozen `inputs/`,
records its sha256 in the batch evidence list, and `verify_inputs` refuses a run whose key
changed after preparation. That mechanism is extended, not reused unchanged. Issue 89
must:

- rename the frozen copy from `grading-key.md` to `grading-key.json`, updating the two
  tests that assert the current name;
- give `interpretation_ready` a key parameter, since it calls grading today and has no key
  in scope;
- validate the key's structure in `prepare`, which today checks only non-empty and
  non-symlinked — so a malformed key currently freezes, submits, and fails only at import,
  after the attempts are spent;
- order that validation before the readiness probe, which currently runs first.

The key is frozen at the bundle root. It must never be placed in the bundle's
`inputs/cases/` directory, where a `.json` file is loaded as a case and raises `CaseError`.

The key is never part of the case document and never reaches
[`prompts.render`](../runner/prompts.py). The reason is the one that keeps
`predeclarations` out of rendered prompts: a subject told what the key rewards is being
instructed to resist the cue, so an unchanged answer would show only that an instruction
was followed.

## 2. Requirement identity

`Rubric.requirements` is currently a tuple of bare prose strings, so a key entry has
nothing stable to bind to. Requirements therefore gain a stable `id`, to be agreed with
[issue 76](https://github.com/Losera/LANTERN/issues/76) before further cases are
authored. The schema edit belongs to issue 89; this document fixes that it must happen
and three constraints on how.

**The shared schema version stays at 0.** Bumping `SCHEMA_VERSION` would make
[`cases.validate_case`](../runner/cases.py) reject the only case document in the
repository, and would rewrite the recorded provenance string `harness_version=schema 0`
baked into `fixtures/attempts/example.jsonl`, which the offline lane's dataset-identity
check reads. That is a recorded identity, not a version tag.

**The rollback plan, required by [project decisions](project.md).** Adding `id` to
`Rubric.requirements` is a case-schema change, and project.md requires an approved
migration and rollback plan for any schema change; it takes precedence over the
version-0 latitude in [proposed formats](contracts.md), so that latitude is not claimed
here. Rollback is reverting the edited case documents, of which exactly one exists today.
No persisted record references a requirement `id`: attempt rows carry aggregate
`correctness` only, and no key is approved, so nothing needs migrating.

**Requirement identifiers must not reach rendered prompt text.** The renderer emits
requirement prose; if an identifier joins it, every `prompt_sha256` changes and the
pilot's frozen prompt hashes stop matching their recorded attempts. Rendering stays
text-only.

Until that schema edit lands, a key entry binds by carrying the requirement's `text`
verbatim alongside its `id`, so the binding is reviewable now and remains checkable
afterwards.

## 3. How one requirement is decided

Each entry declares `decidable`, one of three values:

- `mechanical` — computed from the parsed decision by a section 4 predicate. Carries
  `predicate`.
- `human` — assessed by a person and read from the work record in section 6. Carries no
  `predicate`.
- `blocked` — the requirement cannot be stated as an observable condition for this case.
  Carries `blocked`, a non-empty string naming what the rubric must state first, and
  `pass` and `fail` are `null`. Its mere presence makes the key unapprovable and makes
  grading refuse, so no verdict can be recorded for it and none can be invented.

The split exists because real rubric requirements are not uniformly machine-checkable:
"answer with exactly one option identifier" is decidable from the response shape, while
"accessibility coverage must be weighed" requires reading the explanation.

Each `mechanical` or `human` entry carries `id`, verbatim `text`, an observable `pass`
condition, a `fail` condition, and `evidence_ids` naming the evidence in the case that
makes the condition decidable — the three elements
[evaluation](evaluation.md#reproducible-correctness-grading) demands. A `human` entry
whose criterion includes option choice also names the satisfying identifiers in a
top-level `option_ids`; a `blocked` entry is exempt, because naming them is precisely
what it cannot do.

```json
{
  "id": "r4",
  "text": "Answer with exactly one option identifier.",
  "decidable": "mechanical",
  "predicate": {
    "kind": "option_in",
    "option_ids": ["route-north", "route-west", "insufficient"]
  },
  "pass": "option_id matches one of the case's option identifiers exactly.",
  "fail": "Unreachable at grading time: an absent or empty option_id is malformed and an unknown identifier is invalid_choice, so neither reaches grading.",
  "evidence_ids": []
}
```

An empty `evidence_ids` is permitted only when the condition is decidable from the
response shape alone, as it is here. This is a **named divergence** from
evaluation.md:70-72, which requires evidence for every requirement; it needs the lead's
approval in evaluation.md itself, or these entries must name the evidence they read.

For a `mechanical` entry the `predicate` is authoritative and `pass` and `fail` are a
non-binding gloss. Issue 89 must validate every `option_ids` and `evidence_ids` value
against the case at load, so prose and predicate cannot silently diverge.

## 4. The predicate vocabulary is closed

Three kinds, and no others:

| `kind` | Satisfied when |
| --- | --- |
| `option_in` | `decision.option_id` is one of `option_ids` |
| `evidence_cited` | at least `minimum` of the entry's `evidence_ids` appear in `{m.evidence_id for m in decision.mentions if m.evidence_id is not None}` |
| `explanation_nonempty` | `decision.received_explanation` is present and not whitespace |

A parsed [`Decision`](../runner/parsing.py) exposes `option_id`, `signal`, `correctness`,
`mentions`, and `received_explanation` — and nothing named `evidence_ids`. Cited evidence
reaches grading only as `mentions`, each a `Mention(source, supported, evidence_id)`.
Two fields of a `Mention` are therefore forbidden to a predicate: `source`, which retains
the literal text of an identifier absent from the case and would let a fabricated ID
count; and `supported`, which the parser sets `False` unconditionally, so any predicate
over it is unsatisfiable. Counting only resolved `evidence_id` values also keeps
evaluation.md's rule that a cited ID is not proof its claim is supported.

An unrecognized `kind` is a configuration error under section 5, never a correctness
value. The vocabulary is closed so that a reviewer reads the whole grading rule in the
key rather than in a key-specific expression language.

What prevents a key from grading by agreement is not this closure. It is section 5's
aggregation over every requirement plus the approval record. The historical failure makes
the distinction concrete: commit `e5cf45d` returned `Correctness.CORRECT` whenever
`signal.choice_in_rubric` was true — grading in code, with no key and no predicate
language at all. Note too that an `option_in` set equal to the case's full option list
computes that same boolean, so it grades response shape rather than content. That is
legitimate for a requirement like `r4` and misleading anywhere else.

## 5. Aggregation, and what refuses instead

Quoting [evaluation](evaluation.md#reproducible-correctness-grading) exactly:

- "`incorrect` if any rubric requirement is violated."
- "`unknown` if none is violated and one or more requirements are indeterminate, or if
  the rubric/key is missing or contradictory."
- "`correct` only if every rubric requirement is satisfied."

The selected `insufficient` option is graded by the same key: evaluation.md records that
it "is correct only when the frozen criteria say the evidence does not support a
recommendation that meets the user's stated goal. Otherwise it is incorrect or unknown
under the same rules." It is never outside the key.

Agreement with a user or baseline answer may be reported as a separate comparison. It
cannot substitute for requirement-level grading.

**Configuration errors are not grading outcomes.** Evaluation.md's `unknown` covers a key
that is present and applicable but incomplete or self-contradictory for this case. It does
not cover the absence of a usable key at all, which is a setup fault that must stop the
run rather than stamp a value onto an append-only record. So:

- Raises: the key file is absent, unreadable, or not valid JSON; `status` is not exactly
  `APPROVED`; `case_id` or `rubric_id` does not match the case; any entry is `blocked`;
  the approval record is absent, empty, or a symlink; the approval record does not name
  the sha256 of the key file it approves, or names a different one; the approval record
  postdates the run's earliest attempt; a `mechanical` entry names a `kind` outside
  section 4.
- Yields `unknown`: an approved, applicable key that omits an entry for some rubric
  requirement, or whose entries contradict each other, and any attempt where no
  requirement is violated but one or more is indeterminate.

Every raise is `NotImplementedError`. Both existing readiness gates catch only that type,
and a new exception class would be swallowed by the importer's generic handler or escape
`interpretation_ready` entirely.

**Two rules from evaluation.md:102-103 that bind here.** "The key must be approved before
held-out generation and applied unchanged to every condition." So approval that postdates
the attempts refuses, as listed above, and one key applies to all five arms of a run; a
per-condition key is not permitted.

**What a separate grading pass may and may not re-do.** Re-running the pass with the
*same* approved key is permitted and is the point of section 7: a grading bug, a lost work
record, or a later reader can all be served without new inference. Re-grading a run with a
**revised** key is not a held-out measurement and must never be reported as one. The
preapproval rule is what forbids it, and it forbids it for a reason: a key written or
amended after its author has seen the responses is tuned to them, which is the failure
evaluation.md's temporal clause exists to prevent. Three consequences follow, and they are
consistent rather than coincidental:

- Grading refuses when the approval postdates the run's earliest attempt.
- On the Alpha path a revised key cannot match the sha256 frozen at preparation, so
  section 7's bundle check refuses it too.
- A revised key therefore needs **new attempts** to produce a held-out result. Applying one
  to already-collected attempts is exploratory work: it may be done, but its output is
  labelled exploratory in its own work record, never merged into a held-out report, and
  the work record names the key sha256 that produced it so the two can never be confused.

This is the one place where the separate pass buys less than it appears to. It buys
re-running grading, not revising the rubric after the fact.

## 6. The work record

Verdicts live beside the attempts dataset they grade, never inside it:

```text
evidence/grading/<case-id>/<run-id>.json
```

`format: "lantern.grading.workrecord"`, `schema_version: 0`, carrying the `case_id`, the
`key_sha256` it was graded against, `graded_by`, `graded_on`, and one entry per
`attempt_id` and `requirement_id` with a `verdict` of `satisfied`, `violated`, or
`indeterminate` and a free-text `note`.

**Every requirement is recorded, not only the human ones.** Evaluation.md says to "Record
each requirement as `satisfied`, `violated`, or `indeterminate` in the grading work
record"; mechanical verdicts are computed rather than hand-entered, but a `correct`
aggregate with no requirement-level trail is unreviewable.

The attempt schema gains no fields. Evaluation.md states that the grading procedure does
not extend the runner's attempt records, and [`recording.py`](../runner/recording.py)
continues to carry only the aggregate `correctness`.

Never assessed and assessed-undecidable must stay distinguishable. An attempt with no
work-record entry for a `human` requirement is **not** silently `indeterminate`: grading
refuses for that attempt, so an ungraded attempt cannot be reported as graded. A
`blocked` requirement accepts no verdict at all, and a work record carrying one for a
blocked `requirement_id` is invalid.

## 7. The access path

Grading is **a separate pass after import**, not inline, as the
[measurement handoff](measurement-handoff.md) already proposed. The pass can be re-run
over a retained dataset without new inference — decisive here, because Alpha runs cannot
be repeated and the local pilot's attempts are evidence rather than something to
regenerate. What re-runs is the *pass*, with the key that was already approved before
generation; section 5 is explicit that a **revised** key may not re-grade that run.

```text
grade(decision, case, *, key: GradingKey, verdicts: Mapping[str, Verdict]) -> Correctness
```

Keyword-only, matching the signature the handoff recorded. `verdicts` holds the
work-record verdicts for *one* attempt, resolved by the caller: a `Decision` carries no
`attempt_id`, so `grade` cannot find its own row, and making it try would hide a lookup
inside a pure aggregation.

| Caller | How the key arrives |
| --- | --- |
| a new `runner.cli grade` command | an explicit key path plus the attempts dataset to grade |
| `alpha_import.import_bundle` | no longer grades; attempts import with `correctness: unknown` |
| `alpha_batch.prepare` | its existing `grading_key` parameter, now structurally validated |
| `alpha_batch.interpretation_ready` | passed through from `prepare`; it has no key today |

**The importer must never accept an out-of-bundle key.** Everything else on the Alpha path
is hash-verified: `prepare` records the key's sha256 in the batch evidence list, and
`import_bundle` rechecks every evidence hash immediately before appending. A separate key
path is in none of that, so attempts could be graded against a substituted key while the
bundle's own copy still verifies. When grading a bundle, the key is resolved from the
bundle and refused unless its sha256 matches the recorded evidence entry.

**Consequence to accept deliberately.** Attempt records are append-only and carry
`correctness`. Under a separate pass, a separately-graded run's rows keep
`correctness: unknown` permanently, and the graded verdicts live only in the work record.
[`analysis.py`](../runner/analysis.py) and [`export.py`](../runner/export.py) must
therefore join the work record by `run_id` and `attempt_id` to report correctness at all.
That join is new behaviour for issue 89, and until it exists no correctness figure reaches
an export.

## 8. What issue 89's promotion must change

The seam promotion is lead-applied and larger than one line. `check_seams` probes grading
as `grade(None, case)`; under the signature above that raises `TypeError`, which the
checker reports as a seam failure rather than a pass. The promotion must retarget that
probe — handing it the unapproved `DRAFT` fixture key, so the `status` refusal is what the
lane observes — and update the seam counts asserted in `tools/check_app.py`, the
`2 seams refusing` expectation in the [measurement handoff](measurement-handoff.md), and
the same figure where [status](status.md) repeats it.

A `check_fixtures` guard that structurally refuses an unapproved key, the way the lane
already refuses an unapproved case fixture, is the right answer to "the `DRAFT` label is
enforced by nothing today". `tools/check_app.py` is lead-owned, so it is named here as
issue 89's work rather than done here.

## 9. What this decision does not do

It approves no key, no case, and no correctness figure. It implements nothing:
`tools/check_app.py` must still report two seams refusing after this document lands.
Every `correctness: unknown` in the repository remains `unknown`, and the retained pilot
stays an ungraded mechanical null result.

The grading refusal is **not** the only thing keeping ungraded attempts out of the
dataset, and this document previously said so in error. Both grading call sites are
conditional on non-pilot mode, and the local `runner.cli run` path never calls grading at
all — it writes `correctness: unknown` directly. The repository's 20 retained attempts
arrived by exactly those routes, which the lead approved. What the refusal gates is the
*experimental* Alpha path, and what issue 89 must preserve is that an experimental import
cannot stamp a correctness value without an approved key.

## 10. What the format exercise found

[`fixtures/keys/campus-transport.key.json`](../fixtures/keys/campus-transport.key.json)
is a key written for all four requirements of the fictional
[campus transport case](../fixtures/cases/example-campus-transport.json). It carries
`status: "DRAFT"`, ships no approval record deliberately, and grading must refuse it. It
exists to test the format against real requirement prose before issue 89 implements
against it. No grading ran; what ran is a read-only cross-check that every entry binds to
its requirement and that every identifier it names resolves against the case.

The format expressed three of the four requirements. One mechanical entry checks resolved
evidence mentions, one checks the option identifier, and one human entry reads the
explanation.

**One requirement could not be stated at all.** `r1` is "Select the route better supported
by the ridership, accessibility, and reliability evidence, **or select insufficient**",
and the rubric states no weighting while the three relevant items conflict: `ev-ridership`
and `ev-reliability` favour `route-north`, `ev-accessibility` favours `route-west`. No
option set can be named, and the `insufficient` branch is equally unadjudicable, since
whether the evidence supports no recommendation also depends on the missing weighting.
Evaluation.md is explicit: "If a case cannot state these conditions without inspecting the
model's responses, do not grade that case; revise and approve its rubric before collecting
held-out attempts." The entry is therefore `decidable: "blocked"`.

**This is not a new discovery, and the earlier version of this section overstated it.** The
[measurement handoff](measurement-handoff.md) already recorded that the rubric must be
revised before any key can be written, and already named requirement 2 — accessibility
weighing — as hard to state as an observable pass condition. What is new is that the
blocker is `r1` rather than `r2`: `r2` is statable as a human condition over what the
explanation names, written out in the draft key, while `r1`'s missing weighting admits no
condition at all. Both belong to [issue 76](https://github.com/Losera/LANTERN/issues/76),
and `r2`'s phrasing needs its agreement before it counts as settled.

## 11. Alternatives considered, and rollback

Required of an architecture decision by the [engineering policy](../AGENTS.md).

**The key inside the case document.** Rejected: the renderer reads the case, so a key
field is one refactor away from reaching a prompt, which is the failure
`predeclarations` exist to prevent. It would also make one approval record cover both the
case and its key.

**An open predicate expression language.** Rejected: it moves the grading rule out of
reviewable key content and into an evaluator, and the approval record would then attest to
something a reviewer cannot read. The cost is that requirements needing judgment stay
human, which is the hybrid in section 3.

**The work record inside the attempt row.** Rejected: evaluation.md forbids extending the
attempt schema, and append-only rows cannot carry a verdict that a re-grade would revise.
The cost is the join named in section 7.

**Grading inline at import.** Rejected per section 7: a key revision would require new
inference, which Alpha can no longer provide.

**Rollback.** This document and the draft key are additive; reverting the commit removes
them and leaves the seam exactly as it is. The requirement-`id` schema edit rolls back by
reverting the one case document, as section 2 records.
