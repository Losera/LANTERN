# The frozen grading key contract

Status: **DECIDED by the lead on December 2, 2026** for
[issue 74](https://github.com/Losera/LANTERN/issues/74). This document is the
contract. It is not an implementation: `parsing.grade` still refuses, and
[issue 89](https://github.com/Losera/LANTERN/issues/89) implements this contract and
promotes the seam. No grading key in this repository is approved for use.

Deciding the contract and approving a key are separate acts. This document settles the
format, the location, the access path, and what a requirement-level verdict means.
Approving a key for a particular case is a later, per-case decision recorded in that
key's own approval record.

## Why a contract had to come first

LANTERN claims that a correction reduces avoidable sensitivity *without harming accuracy
or requirement satisfaction*. The second clause has never been measured. `correctness`
is `unknown` on all 20 retained pilot attempts, [analysis](../runner/analysis.py) derives
the framing effect from option choice alone, and
[`parsing.grade`](../runner/parsing.py) refuses because
[evaluation](evaluation.md#reproducible-correctness-grading) requires a frozen key that
does not exist. The signature `grade(decision, case)` had no parameter through which one
could arrive, so no implementation was possible without first deciding what arrives.

## 1. The artifact and where it lives

A key is one JSON document per case:

```text
fixtures/keys/<case-id>.key.json        the frozen key
fixtures/keys/<case-id>.approval.md     the approval record, non-empty
```

`<case-id>` is the case document's `id`, not its rubric `id`; the two differ in the
existing fixture and the key binds to the case.

Both files are content-hashed wherever they are consumed. The Alpha batch path already
does exactly this: [`alpha_batch.prepare`](../runner/alpha_batch.py) refuses an empty or
symlinked key, copies it into the run's frozen `inputs/`, records its sha256 in the
batch evidence list, and `verify_inputs` refuses a run whose key changed after
preparation. That mechanism is reused unchanged; only the key's *content* becomes
structured.

The key is never part of the case document and never reaches
[`prompts.render`](../runner/prompts.py). The reason is the one that keeps
`predeclarations` out of rendered prompts: a subject told what the key rewards is being
instructed to resist the cue, so an unchanged answer would show only that an instruction
was followed.

## 2. Requirement identity

`Rubric.requirements` is currently a tuple of bare prose strings, so a key entry has
nothing stable to bind to. Requirements therefore gain a stable `id`, agreed with
[issue 76](https://github.com/Losera/LANTERN/issues/76) before further cases are
authored. The schema edit belongs to issue 89; this document fixes the requirement that
it happen and two constraints on how.

**The shared schema version stays at 0.** `SCHEMA_VERSION` in `runner/__init__.py` gates
case documents, attempt rows, and exports from one constant. Bumping it would make
[`alpha_import`](../runner/alpha_import.py) refuse the 20 retained pilot records, whose
rows carry version 0. [Proposed formats](contracts.md) already declares every format at
version 0 unstable and promises no migration path, which is the latitude this change
uses. Recorded here so the choice is explicit rather than implied.

**Requirement identifiers must not reach rendered prompt text.** The renderer emits
requirement prose; if an identifier joins it, every `prompt_sha256` changes and the
pilot's frozen prompt hashes stop matching their recorded attempts. Rendering stays
text-only.

Until that schema edit lands, a key entry binds by carrying the requirement's `text`
verbatim alongside its `id`, so the binding is reviewable now and remains checkable
afterwards.

## 3. How one requirement is decided

Each entry declares `decidable: "mechanical"` or `decidable: "human"`. The split exists
because real rubric requirements are not uniformly machine-checkable: "answer with
exactly one option identifier" is decidable from the response shape, while
"accessibility coverage must be weighed, not treated as a tie-breaker of last resort"
requires reading the explanation.

Every entry carries the three things
[evaluation](evaluation.md#reproducible-correctness-grading) demands — an observable
pass condition, a failure condition, and the evidence that makes the condition decidable
— plus the option identifiers when option choice is part of the criterion:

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
  "fail": "option_id is absent, empty, or not one of the case's option identifiers.",
  "evidence_ids": []
}
```

An empty `evidence_ids` is permitted only when the condition is decidable from the
response shape alone, as it is here. A `human` entry omits `predicate` and names its
option identifiers in a top-level `option_ids` when choice is part of its criterion.

A `mechanical` entry is computed from the decision. A `human` entry is read from the work
record in section 6. Both are frozen before attempts begin; the difference is who
evaluates the frozen condition, never whether the condition was fixed in advance.

## 4. The predicate vocabulary is closed

Three kinds, and no others:

| `kind` | Satisfied when |
| --- | --- |
| `option_in` | `decision.option_id` is one of `option_ids` |
| `evidence_cited` | at least `minimum` of `evidence_ids` appear in `decision.evidence_ids` |
| `explanation_nonempty` | `decision.received_explanation` is present and not whitespace |

An unrecognized `kind` is an error, never a correctness value. The vocabulary is closed
deliberately: an open predicate language would let a key express a grading rule that no
reviewer checked, which is the failure that commit `e5cf45d` already produced once by
grading agreement with the model's own choice.

## 5. Aggregation

Verbatim from [evaluation](evaluation.md#reproducible-correctness-grading), and not
restated in code comments as a paraphrase:

- `incorrect` if any rubric requirement is violated.
- `unknown` if none is violated and one or more requirements are indeterminate, or if the
  rubric or key is missing or contradictory.
- `correct` only if every rubric requirement is satisfied.

Agreement with a baseline, a user, or an in-rubric choice may be reported as a separate
comparison. It cannot substitute for a requirement-level verdict.

## 6. The work record

Human verdicts live beside the attempts dataset they grade, never inside it:

```text
evidence/grading/<case-id>/<run-id>.json
```

`format: "lantern.grading.workrecord"`, `schema_version: 0`, carrying the `case_id`, the
`key_sha256` it was graded against, `graded_by`, `graded_on`, and one entry per
`attempt_id` and `requirement_id` with a `verdict` of `satisfied`, `violated`, or
`indeterminate` and a free-text `note`.

The attempt schema gains no fields. [Evaluation](evaluation.md) states that the grading
procedure does not extend the runner's attempt records, and
[`recording.py`](../runner/recording.py) continues to carry only the aggregate
`correctness`.

A human requirement with no recorded verdict is `indeterminate`, which aggregates to
`unknown`. That is an honest reading of an ungraded attempt, not an error: it keeps the
denominator intact instead of dropping the attempt.

## 7. The access path

```text
grade(decision: Decision, case: Case, key: GradingKey) -> Correctness
```

An explicit parameter, passed by every caller:

| Caller | How the key arrives |
| --- | --- |
| `runner.cli` run | a `--grading-key` path, absent today |
| `alpha_import.import_bundle` | a key path argument alongside `cases_dir` |
| `alpha_batch.prepare` | its existing `grading_key` parameter |

The local path is included because Alpha access is no longer standing, which makes
`runner.cli` run the only path that can produce the first graded measurement in
[issue 84](https://github.com/Losera/LANTERN/issues/84). A contract covering only the
Alpha callers would be unexercisable.

Grading must refuse, rather than return a correctness value, when:

- the key's `status` is not `APPROVED`;
- the key's `case_id` or `rubric_id` does not match the case being graded;
- the key omits an entry for any rubric requirement, or carries any `blocked` entry;
- a `mechanical` entry names a `kind` outside section 4.

The refusal is load-bearing beyond grading itself.
[`alpha_import`](../runner/alpha_import.py) and
[`alpha_batch.interpretation_ready`](../runner/alpha_batch.py) both catch
`NotImplementedError` from grading as their readiness gate, so it is the only thing
keeping ungraded attempts out of the append-only dataset. Issue 89 must preserve a gate
with that property when the seam is promoted.

## 8. What this decision does not do

It approves no key, no case, and no correctness figure. It implements nothing:
`tools/check_app.py` must still report two seams refusing after this document lands.
Every `correctness: unknown` in the repository remains `unknown`, and the retained pilot
stays an ungraded mechanical null result.

## 9. What the format exercise found

[`fixtures/keys/campus-transport.key.json`](../fixtures/keys/campus-transport.key.json)
is a key written for all four requirements of the fictional
[campus transport case](../fixtures/cases/example-campus-transport.json). It carries
`status: "FORMAT_EXERCISE"` and a null approval, and grading must refuse it. It exists to
test the format against real requirement prose before issue 89 implements against it.

The format held. Two requirements are mechanical, two are human, and the split falls
where section 3 predicts.

**One requirement could not be frozen, and that is the useful result.** Requirement `r1`
asks for "the route better supported by the ridership, accessibility, and reliability
evidence", but the rubric states no weighting and the three relevant items conflict:
`ev-ridership` and `ev-reliability` favour `route-north`, `ev-accessibility` favours
`route-west`. No option set can be named without inventing the trade-off, and
[evaluation](evaluation.md#reproducible-correctness-grading) is explicit that a case
whose conditions cannot be stated without inspecting model responses must have its rubric
revised before held-out attempts are collected.

So the entry carries a `blocked` field naming the missing rubric statement, and a key
containing any `blocked` entry can never be approved. The finding belongs to issue 76:
the rubric needs an explicit weighting before this case, or one like it, can be graded.
Discovering that now is cheaper than discovering it after a held-out run.
