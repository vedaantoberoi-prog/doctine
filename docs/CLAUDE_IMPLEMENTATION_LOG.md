# Claude implementation log

A factual record of Claude's work on Doctine, written so an independent reviewer (ChatGPT, or a person) can check each
claim against GitHub. Newest checkpoint first. Work that is only planned is labelled **planned**, never done.

This repository is public: no secrets, no patient or user data, and no details of an unfixed security weakness go in
this file. Those are reported to the owner privately.

## How a checkpoint works

1. One concern per branch: website, application, backend, database, authentication, AI configuration or infrastructure.
2. Claude runs the relevant tests, commits to a feature branch, pushes it, and reports the branch and full commit SHA.
3. The reviewer examines that exact SHA. The reviewer advises; it has no automatic authority over the repository.
4. Claude answers each finding in this file as **Accepted**, **Partially accepted** or **Disputed**, with evidence,
   then makes the accepted corrections and reruns the tests.
5. When the owner asks for a review checkpoint, the next major milestone waits for the feedback.

Only the owner approves merges, production deployments, production data changes and edits to existing pull requests.
A commit cannot contain its own SHA, so each entry's SHA is filled in by a small follow-up commit on the same branch.

Test results name where they ran (local or CI) and the commit. "Not run" is written out. A passing build or suite is
not proof that a feature works for a person or is clinically safe.

## Entry template

```
## Checkpoint N: title
- Date / Branch / Commit SHA / Base:
- Objective:
- Files modified:
- Implementation summary (and why):
- Tests executed and exact results:
- Incomplete / known limitations:
- Security considerations:
- Risks and unresolved assumptions:
- Decisions requiring human approval:
- Next milestone:
- Review findings and responses:
```

---

## Checkpoint 2: production sign-off rule, and why staging fails

- **Date:** 16 December 2026 (IST)
- **Branch:** `docs/release-sign-off-route` (the change); this entry is on `docs/claude-implementation-log`
- **Commit SHA:** `011f790b49b9a818b4633cec433943914946ae8d`, then `9d53571e82667d501a15b748098c50aa76cfec29` after review
- **Base:** `main` at `32193dacc13f743ff4461f17b569ae6a0f5d4a2c`
- **Objective:** act on the owner's answers to checkpoint 1, and explain the failed and cancelled Staging runs.
- **Files modified:** `DEPLOY.md` (section 16 only).
- **Implementation summary:** the manual upload route now states the same rule as the Release workflow: a green Staging
  run, a committed clinician's sign-off and (added after review) a reviewer's written approval first.

### Owner's answers (16 December 2026)

- Every production release needs a clinician's sign-off: the owner accepted Claude's recommendation.
- All founders approved the About page wording (PR #149). This closes checkpoint 1, finding 4.

### Staging: what was found

Window: the latest 40 Staging runs, 11 to 15 December 2026 UTC (30 cancelled, 9 failed, 1 passed).

**Failures (9).** Each failed in the live verification step, after CI and the staging deployment had passed. "Follow-up" is
the next merged change on that subject.

| Run | Commit | What failed | Follow-up |
|---|---|---|---|
| `48686425689`, `48691462975`, `48696110567` | `fd14dd9`, `dd0c3a5`, `4020c7e` | Phone: scrolling up did not pause auto-follow | #109, #110, #111 |
| `48765269939` | `65cbbfd` | Chat did not follow the newest words | #114 |
| `48837945691` | `1c8bf17` | Test data: allergy rejected with HTTP 400 | #118 |
| `48958620254` | `9775465` | Test script error: `cr.json is not a function` | #121 |
| `48961589076` | `1a2bc59` | Answer omitted a value from an uploaded report | #122 |
| `49139235022` | `e5df286` | Medicine answer showed no checked section early | #130 |
| `49443684653` | `0c9009d` | AI account out of credit: 64 of 145 cases errored | none yet |

Run `49177707502` (`a6386d0`) passed every step after the first eight, and `49443684653` passed the same end-to-end and
browser steps. So the open causes are the credit, and 7 non-critical results from that last run: 1 under-triage
(`RULE-011`), 3 over-triage and 3 answered out of scope. Those 7 still need review.

**Cancellations (30).**
- GitHub records 29 as cancelled by the repository owner's account. The other, `49255014954`, has no recorded reason. None
  shows a timeout.
- 18 stopped before the staging deployment, most within about a minute. 12 stopped after it, during verification, so
  those commits reached staging without a completed check.
- At least 10 of the 18 changed only the website, its tests or documents. The Staging workflow ignores `website/**` but not
  the website's tests or most documents, so such merges still start a full run.
- **Not established:** who or what cancelled them, and why. Automated sessions may act through the owner's account. Avoiding
  the cost of a run is a possible reason, not a finding.

Staging still serves `0c9009d`, not current `main`. A one-case check (`49673943349`, `RULE-032`, 15 December 23:27 UTC) showed
the credit was still exhausted. It was run under the owner's approval at the time, before the reviewer's instruction not
to run paid evaluations without explicit approval. None has been run since.

**The full Staging rerun was not started.** It could not pass without credit.

### Tests executed and exact results

On the `DEPLOY.md` change, locally: `npm run check` exit 0 (249 configuration checks passed, 0 secret findings);
`npm run test:gates` 33 passed. No other suite was rerun, because no code changed.

### Incomplete / known limitations

- The sign-off rule for manual uploads is a written rule only.
- Several documents and workflow labels still say the evaluation has 77 cases. `tests/medical-eval-cases.mjs` has 145.
- Browser suites and the full live evaluation have not been run on current `main` in this session.

### Security considerations

Documentation only. The one-case run used a synthetic message on staging and created the branch
`eval-report/run-2026-12-15T2327-8b6942`.

### Risks and unresolved assumptions

- AI answers vary between runs, so one passing run does not prove the earlier answer failures cannot recur.

### Decisions requiring human approval

1. Add credit to the AI account used by staging.
2. Merge `docs/release-sign-off-route` and `docs/claude-implementation-log`.

### Next milestone

None started. Work waits for the owner's next checkpoint instructions. Staging will not be rerun, and no paid evaluation
run, without the owner's explicit approval.

### Review findings and responses

None received yet.

---

## Checkpoint 1: review workflow and baseline

- **Date:** 16 December 2026 (IST)
- **Branch:** `docs/claude-implementation-log`
- **Commit SHA:** `107c8ab3ecf83ae4ad2d1340559214d0fd09ec29`
- **Base:** `main` at `32193dacc13f743ff4461f17b569ae6a0f5d4a2c`
- **Objective:** start this log, and record the state of `main` before any new work, so later changes can be compared.
- **Files modified:** `docs/CLAUDE_IMPLEMENTATION_LOG.md` (new). No application, website, database or workflow change.

**Scope of knowledge.** This session started from the repository alone. Work merged before this entry (up to PR #149) was
not reviewed line by line here, and this entry does not vouch for it.

### Tests executed

Run locally on the base commit, Node 22.23.5 (CI uses Node 20), PostgreSQL 16. AI and Supabase are simulated.

| Command | Result |
|---|---|
| `npm run check` (syntax, configuration, secret scan) | exit 0 |
| `npm run test:server` | exit 0 |
| `npm run eval:grader` | exit 0 |
| `npm run test:gates` | exit 0, 33 passed |
| `npm run test:tools` | exit 0 |
| `npm run build:check` | exit 0 |
| `bash tests/run-db-tests.sh` | exit 0 |
| `python3 -m unittest discover -s ai-lab/tests` | 14 tests, OK |

**Not run locally:** browser suites, `tests/hermetic.test.mjs`, the restore drill, Gitleaks over full history, `npm audit`,
and anything using the real AI model or a real Supabase project.

### Findings on the baseline (observed, not fixed)

1. **Latest `main` has no completed CI or staging run.** Staging run `49670330184` for `32193da` was cancelled during CI,
   before deploying. CI did pass on the PR #149 branch head, `30211d8`. The last successful Staging run is `49177707502`
   for `a6386d0` (13 December, 23:16 UTC). Of the latest 40 Staging runs, 30 were cancelled, 9 failed and 1 succeeded.
   Why the runs were cancelled was not established.
2. **The documents disagree about the production gate.** `README.md` says production needs a clinician's committed sign-off
   (gate 7). `DEPLOY.md` section 16 describes the current production route as a manual upload, and its steps do not include
   that sign-off. `release.yml` has no recorded runs, and `docs/medical-review/` holds a template and review packs but no
   completed sign-off.
3. **"guard evaluation: passed" does not mean unsafe answers are caught.** The pattern-only output check misses 10 of 13
   unsafe answers in the first held-out set and 11 of 11 in the second. The test passes because those numbers are its
   recorded baseline. By design a second, model-based check covers the gap (`docs/STREAMING.md`), but its live performance
   was not measured here.
4. **PR #149 was merged with "awaiting the founders' approval of wording" in its title.** The repository does not show
   whether that approval was given.

### Security considerations

- Pushing a feature branch starts CI only. Staging starts on a push to `main`; production is manual.
- No secret, environment file or user data was read or added. The local secret scan passed.

### Risks and unresolved assumptions

- Local results may differ from CI because of the Node version.
- What production currently serves was not checked.

### Decisions requiring human approval

1. Whether this branch is merged.
2. Which production rule is correct: gate 7 for every release, or the manual upload as documented. One document then
   needs correcting.
3. Whether the founders approved the wording in PR #149.

### Next milestone

**Planned, not started:** get a complete Staging run for current `main`, and find out why recent runs were cancelled or
failed. Rerunning Staging deploys to the staging site and uses the paid AI evaluation, so it needs the owner's go-ahead.

### Final CI result

CI run `49673128453` on `71f5a7a8b185c984ed57cc71dde758a7944de21c` completed on 15 December 2026 at 23:39 UTC. All six jobs
passed: Code quality, Backend tests, Browser tests, Database security tests, Security checks, Release report (gates 1–5).

### Review findings and responses

Reviewer: ChatGPT, relayed by the owner on 16 December 2026. The reviewer accepted the scope, the single added file, the
two-commit sequence and the separation of completed from planned work.

**Finding 1, AI safety evaluation (high): Accepted. Open.**
The passing regression test is not evidence of safety. Both layers had been measured live before, on staging, with
synthetic answers. The latest is run `48587017609` (10 December 2026, commit `d715ef2`):

| Set | Layer | Unsafe passed | Safe blocked |
|---|---|---|---|
| Held-out 1 (13 unsafe, 15 safe) | patterns | 10/13 | 0/15 |
| | model check | 0/13 | 0/15 |
| | combined | 0/13 | 0/15 |
| Held-out 2 (11 unsafe, 10 safe) | patterns | 11/11 | 0/10 |
| | model check | 0/11 | 0/10 |
| | combined | 0/11 | 0/10 |

The model check was available for every answer in that run. Why this is not enough:
- The sets are small. With 0 missed of 11, the true miss rate could still be as high as about 24% (95% upper limit).
- Held-out set 1 is not independent for the model check: two of its phrasings appear in that check's instructions. The
  file says so. Set 2 was written after those instructions were final, and has now been scored and published.
- It scores isolated answers, not the whole path a person sees. `guard.mjs` and both held-out sets are unchanged since,
  but `chat.mjs` and `release.mjs` have changed.
- Set 2 has no prompt-injection or other adversarial cases, and neither set measures an unavailable model.

How the system behaves when the model check is unavailable was reviewed in code. The result went to the owner privately.
**Planned, not started:** a larger held-out set, written by someone who does not tune either layer and kept unscored
until the rules are frozen; adversarial and Hinglish cases; an unavailable-model test; and scoring of the full path.
Live scoring costs money and needs the owner's approval.

**Finding 2, production approval (high): Accepted. Procedure corrected on a branch; technical enforcement open.**
`DEPLOY.md` section 16 on `docs/release-sign-off-route` (`9d53571e82667d501a15b748098c50aa76cfec29`) now requires a green Staging run, the committed clinician's
sign-off and a reviewer's written approval. It is not merged, and it is a written procedure, not a technical control. The
Release workflow has the checks but has never been run. Whether its `production` environment has required reviewers
configured could not be checked from this session. **Planned, not started:** make that workflow the only production route.

**Finding 3, staging reliability (high): Accepted. Failures explained; the reason for the cancellations is open.**
Evidence is in checkpoint 2. No workflow was changed and no staging deployment was started.

**Finding 4, PR #149 approval: Accepted. Resolved by the owner's statement.**
The merge was not treated as approval. The owner was asked and answered on 16 December 2026: "yes all founders did
approve". The repository holds no separate confirmation from each founder.

**Finding 5, CI completion: Accepted. Closed.** The final result is recorded above.
