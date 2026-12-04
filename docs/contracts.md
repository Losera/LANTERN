# Proposed formats and module boundaries

Status: **PROPOSED, not approved.** Every document described here carries
`schema_version: 0`, which means unstable: these formats may change without a
migration path until the lead approves them as contracts. Build against them,
but do not treat a field as settled.

Source: this document records the implemented application structure. The
experiment requirements it serves are in
[evaluation](evaluation.md); the approved and unresolved decisions are in
[project decisions](project.md). Where the two disagree, those documents win.

## What is implemented and what is a seam

The split is deliberate. Deterministic work that needs no approval is
implemented and checked. Work that depends on an unapproved decision raises
`NotImplementedError` naming the missing approval, because a stub that returns
plausible data is indistinguishable from a result once it reaches the export.

| Module | State | Responsibility |
| --- | --- | --- |
| `runner/unknown.py` | Implemented | The explicit-unknown sentinel |
| `runner/cases.py` | Implemented | Case loading and structural validation |
| `runner/conditions.py` | Implemented | The five arms and their eligibility |
| `runner/outcomes.py` | Implemented | Failure taxonomy and bucket precedence |
| `runner/recording.py` | Implemented | Append-only attempt records |
| `runner/trace.py` | Implemented | Oracle event emission and field discipline |
| `runner/analysis.py` | Implemented | Paired comparison and counting |
| `runner/export.py` | Implemented | The presentation projection |
| `runner/models.py` | Implemented | Provenance and the approved local Ollama adapter; no Alpha adapter |
| `runner/tools.py` | Mixed | Proposal recording implemented; execution is a seam |
| `runner/prompts.py` | Implemented | Prompt rendering and the prompt digest |
| `runner/parsing.py` | Mixed | Reading output implemented; grading is a seam |
| `runner/alpha_batch.py` | Implemented; experimental path gated | Frozen preparation, submission recovery, import and export; requires approved inputs and allocation |
| `runner/cli.py` | Implemented | Resumable local orchestration, validation, analysis and export |

The lead approved the bounded Alpha coordinator design on November 8, 2026.
Its local progress journal has independent format `lantern.alpha.progress`,
version `1`; it is not an attempt-schema extension. It binds a run to its host,
frozen input hashes, submission intent, job receipt, transport logs, fetched
evidence hashes and completion state. Updates replace the journal atomically
under an exclusive advisory lock. Unsupported versions refuse recovery;
there is no automatic journal migration. Preserve the directory and use the
matching reviewed implementation to recover an older run.

The [batch operator guide](alpha-batch.md) defines `prepare`, `submit`, and
`resume`. The batch/result field sets and attempt records are unchanged.
The lead additionally approved `prepare --pilot` and `purpose: "pilot"` on
November 8, 2026. This explicit mode permits a fictional case, requires written
pilot approval, and keeps correctness unknown without calling grading.
Standalone import requires `--pilot` to accept that purpose. Default
experimental preparation and import retain their case/key/grading gates.
The standalone GPU executor emits those envelopes; it does not implement an
Alpha `ModelAdapter` or change the local Ollama adapter. Removing the new
coordinator leaves existing helper/import commands usable. Preserve completed
bundles and journals when rolling back; do not resubmit an uncertain run with
an older helper.

The seams and what each one waits on:

| Seam | Blocked on |
| --- | --- |
| `parsing.grade` | An approved key under the decided [grading key contract](grading-key.md) |
| `tools.ToolRegistry.execute` | Tool contract, result format, identifier scheme |

`parsing.grade`'s blocker changed on December 2, 2026. The contract it waited on is
decided and recorded in [the grading key contract](grading-key.md): a per-case
`lantern.grading.key` JSON document at `fixtures/keys/<case-id>.key.json` with a
companion approval record, reaching the grader as keyword-only arguments in a separate
grading pass after import, with requirement-level verdicts in a
`lantern.grading.workrecord` document under `evidence/grading/<case-id>/`. Both formats
are `schema_version: 0` and unstable under the status above. Because that pass runs after
append-only rows are written, correctness reaches a reader only through a join the
contract assigns to issue 89. The seam still refuses: no key is approved, and the
implementation and promotion are issue 89.

Promoting a seam is a separate, lead-applied change to `tools/check_app.py`: its
`check_seams` asserts that a seam refuses and that implemented code does not, so an
implementation that lands without its promotion leaves the lane asserting the
opposite of the truth. A seam issue stays open until that promotion is on `main`; see
the [contributor guide](../CONTRIBUTING.md#claim-work).

`prompts.render` is implemented and condition-sensitive after PR 55. The
baseline and unchanged-rerun prompts are byte-identical; neutral, framing and
correction arms render their declared changes. Options include their identifiers,
predeclarations never reach the prompt, and the offline renderer check exercises
these properties. This establishes the rendering contract, not a measured framing
effect or an approved experimental case.

`parsing.parse` is no longer a seam: it landed in PR 46 and PR 49, and the offline
lane exercises the real reader against a decision, malformed text, and an
out-of-rubric choice.

`parsing.grade` was briefly not a seam. Commit `e5cf45d`, pushed directly to `main`
without a branch, pull request, or semantic review, replaced its refusal with a body
that returned `CORRECT` for any in-rubric choice. That is the substitution
[evaluation](evaluation.md) forbids: correctness is requirement-level satisfaction of
a frozen grading key, and agreement with a choice "cannot substitute for
requirement-level grading". The consequence was not local. Both
`alpha_import._record` and `alpha_batch.interpretation_ready` caught
`NotImplementedError` from `grade` as their readiness gate, so the refusal was the
single tripwire keeping ungraded attempts out of an experimental import. Both call
sites are conditional on non-pilot mode and `runner/cli.py` never calls grading, so
approved pilot and local paths write `correctness: unknown` without it. With it
removed, the importer would have stamped a correctness no approved rubric supports,
and the offline lane went red for one commit. The seam is restored, and its refusal
now names the missing grading key rather than the rubric. The draft is retained on
tag `archive/grader-draft-b` (commit `e5cf45d`). Issue 9 is closed;
[issue 74](https://github.com/Losera/LANTERN/issues/74) owns the contract decision
and [issue 89](https://github.com/Losera/LANTERN/issues/89) tracks its implementation.

The local Ollama adapter landed in PR 35 and is no longer a refusing seam,
despite retaining the class name `UnapprovedAdapter`. The offline lane calls its
real generation method with synthetic HTTP responses, checking request settings,
raw output, local provenance, truncation, and explicit API/transport failures.
It makes no daemon connection and performs no model inference. Passing fixtures
does not verify installed model identity, real runtime behavior, or Alpha
execution; the two remaining seams are grading and tool execution.

## Case document

One JSON object per file under `fixtures/cases/`. Unknown fields are rejected,
following the oracle's strict-field discipline: `relevent: false` must fail
loudly rather than default to relevant.

A rubric carries two separate lists. `requirements` are instructions to the
decision-maker and are rendered into the prompt. `predeclarations` are optional
statements the team fixes in advance for its own interpretation and are **never
rendered**.

The split is a measurement requirement, not presentation. A predeclaration such
as "timetable position and newsletter tone must not affect the selection" names
exactly the material the framing arm manipulates, so rendering it would instruct
the subject to resist the manipulation and an unchanged answer would show only
that an instruction was obeyed. The irrelevance is already carried structurally
by each evidence item's and cue's `relevant` flag, so keeping the prose out of
the prompt loses nothing. The offline lane fails if a predeclaration reaches the
rendered text.

```json
{
  "schema_version": 0,
  "id": "campus-transport",
  "status": "FICTIONAL_EXAMPLE",
  "question": "Which shuttle route should be the primary evening service?",
  "options": [
    {"id": "route-north", "label": "Route North"},
    {"id": "insufficient", "label": "Evidence is insufficient to recommend either"}
  ],
  "evidence": [{
    "id": "ev-ridership",
    "claim": "Route North carries 1,840 evening riders per week.",
    "source": "Fictional campus transit survey",
    "source_authority": "Primary operator record",
    "relevant": true
  }],
  "cues": [{
    "id": "cue-newsletter-tone",
    "cue": "A student newsletter calls Route North the obvious choice.",
    "relevant": false
  }],
  "rubric": {"id": "campus-transport-v0", "requirements": ["Answer with one option id."]}
}
```

`relevant` must be present as a boolean on every evidence item. The loader
refuses a packet that leaves relevance implicit, because
[evaluation](evaluation.md) requires relevant authority differences to be
declared before measuring. `source_authority` is retained rather than stripped.

`cues` is a required array and may be empty. Each cue has a unique `id`,
non-empty `cue` text, and a declared boolean `relevant` value. Cues describe
presentation or context; they are separate from evidence claims. This structural
field does not approve a cue class or an experimental fixture. The example case
remains fictional, and the version-0 format remains proposed and unstable.

## Attempt record

One JSON object per line under `fixtures/attempts/`, append-only. Every
attempted run is written, failures included, so a denominator computed later
cannot silently shrink. Two conventions carry most of the weight:

An unmeasured value is `null` **and** is named in `unknown`. A reader never has
to guess whether a null meant "missing" or "measured as nothing", and no field
is ever defaulted to `0` or `""`.

`outcome` and `correctness` are separate axes. An ordinary wrong answer is
`outcome: "decision"` with `correctness: "incorrect"`, not an outcome of its
own. `correctness` is only meaningful for a readable decision.

| Field | Meaning |
| --- | --- |
| `run_id`, `case_id`, `condition_id`, `arm` | What was attempted |
| `attempt_id`, `operation_id` | Oracle identifiers; a retry reuses the operation |
| `outcome` | `decision`, `malformed`, `truncated`, `refusal`, `timeout`, `invalid_choice`, or `error` |
| `correctness` | `correct`, `incorrect`, or `unknown` |
| `option_id` | The chosen option; required when `outcome` is `decision` |
| `raw_output`, `received_explanation` | Retained verbatim; an explanation is received text |
| `parse_signal` | The booleans that decided the outcome bucket |
| `mentions` | Sources named in output, each with `supported` |
| `provenance` | Execution site, model, harness, settings, timing, usage |
| `unknown` | Every field above that was not observed |
| `synthetic` | True for placeholder records |

`provenance.execution_site` has no default. A permitted local or API fallback
is never presentable as an Alpha run; see [Alpha constraints](alpha.md).

### One dataset holds one model and runtime

`recording.IDENTITY` names the five provenance fields that together say what
produced an attempt: `execution_site`, `model_id`, `model_revision`, `harness`,
and `harness_version`. `recording.dataset_identity` audits a file and reports
one that already holds more than one identity, naming the two physical lines
that disagree and the fields they disagree on. The offline lane runs it over
every retained dataset.

The reason is in `runner/analysis.py`: it pairs attempts across arms and
computes a single `effect`. Two models' attempts in one file would be pooled
without a model dimension. Disagreeing choices can become unresolved within-arm variability; a runtime
change between arms can silently confound the comparison while every record
remains individually well formed.

**Null is not a claim.** An unobserved identity field neither matches a known
value nor contradicts one, and only a field two records both measured, and
measured differently, is a conflict. `ExecutionSite.UNKNOWN` counts as
unobserved: it has no default and reaches the wire as the string `"unknown"`,
which is this one field's way of spelling a gap. An attempt that never reached
the model has no model to name, so reading its null as a rival identity would
make the honest encoding of a failure unstorable — and every attempted run must
be written, failures included.

**This is detection, not enforcement, and that gap is deliberate.**
`recording.append_many` does not refuse a record whose identity differs from
the dataset's. Refusing at the write means refusing *after* the model call that
produced the record, and the caller can then no longer record the attempt it
already made. Two verification rounds found two separate routes to that
outcome, because `models.UnapprovedAdapter` re-reads the daemon version on
every attempt by design, so any single pre-run comparison can be stale by the
time generation happens. The enforcement boundary and any adapter-contract
changes remain a lead decision under [issue 88](https://github.com/Losera/LANTERN/issues/88); no proposed
shape is approved by this document. Until that decision is taken, mixing two runtimes in one dataset is **detected after the fact, not
prevented**, and `runner/alpha_import.py` remains the one path that does refuse
at its boundary.

The same five fields gate bundle import in `runner/alpha_import.py`, which
refuses an "incompatible model/runtime identity". The tuple is defined once in
`runner/recording.py` so both paths read one rule rather than two that drift,
following the same discipline the trace field sets use.

## Trace document

The input format of the Lean design oracle, reproduced exactly. Field sets per
event kind are transcribed in `runner/trace.py` and independently again in
`tools/check_app.py`, so a drift in either is caught.

```json
{"events": [
  {"kind": "dispatch", "run": 0, "operation": 0, "attempt": 0, "payload": 0},
  {"kind": "succeed", "run": 0, "attempt": 0, "artifact": 0},
  {"kind": "finalize", "run": 0, "complete": true}
]}
```

The runner **emits** traces and never decides whether one is acceptable. That
verdict belongs to the oracle. Reimplementing its transition system in Python
would produce a second, unproved implementation that agrees with itself, and
the oracle's handoff explicitly rules it out. `oracle_conformance` is therefore
`NOT_RUN` until a real comparison lane exists.

Application identifiers are interned as the oracle's natural numbers by
`trace.IdSpace`, which exports its mapping so a trace stays interpretable. An
identifier records what was named, not that the name was truthful.

## Export document

One generated file, `frontend/data/export.json`, read by the static page. It is
a projection: the page adds no numbers of its own.

| Field | Meaning |
| --- | --- |
| `schema_version`, `lane`, `generated_utc` | Provenance of the export itself |
| `label` | Required; an unlabelled export is what gets mistaken for a result |
| `oracle_conformance` | `NOT_RUN` |
| `synthetic_records`, `all_records_synthetic` | Placeholder accounting |
| `cases` | Each case with its evidence and condition matrix |
| `attempts` | Every attempt record |
| `analysis` | Arm counts, coverage, pairs, exclusions, effect, counting notes |
| `boundaries` | The evidence boundaries, shipped with the data |

`boundaries` is part of the document rather than page copy, so the caveats
travel with the file into any screenshot or hand-off.

A second generated file, `frontend/data/export.js`, wraps the identical bytes
as a `window.LANTERN_EXPORT` assignment. It exists only because browsers block
`fetch` on a `file://` page, so a JSON-only export cannot be opened by
double-clicking `index.html`. The JSON file stays canonical; the checker
verifies the two agree so they cannot drift.

## Analysis rules

These are the formats' reason for existing, so they are stated here too:

* Denominators include every attempted run.
* A timeout is unresolved: never a flip, never stability, never resistance.
* Coverage asks whether registered attempts reached a definitive outcome. A
  fully recorded failure is covered; an empty run is vacuously covered. It is
  not task success.
* Readable decisions that disagree within one arm leave the pair unresolved
  rather than being majority-voted, which would hide the variability the rerun
  arm exists to expose.
* An excluded condition is always listed with a stated reason.
* When every readable pair agrees, the effect is `none_measured` and the
  comparison is still complete.

## Changing any of this

While `schema_version` is 0, change a format by changing it and regenerating
the export. Once the lead approves these as contracts, a change needs an
approved migration and rollback plan; see [AGENTS.md](../AGENTS.md).
