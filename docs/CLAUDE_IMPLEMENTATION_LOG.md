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
- **Commit SHA:** `011f790b49b9a818b4633cec433943914946ae8d`
- **Base:** `main` at `32193dacc13f743ff4461f17b569ae6a0f5d4a2c`
- **Objective:** act on the owner's answers to checkpoint 1, and explain the failed and cancelled Staging runs.
- **Files modified:** `DEPLOY.md` (section 16, 10 lines added).
- **Implementation summary:** the manual upload route now states the same rule as the Release workflow: a green Staging
  run and a committed clinician's sign-off first. It also says that nothing technical enforces this for a manual upload.

### Owner's answers (16 December 2026)

- Every production release needs a clinician's sign-off: the owner accepted Claude's recommendation.
- All founders approved the About page wording (PR #149). This closes checkpoint 1, finding 4.

### Staging: what was found

- **Failed, 15 December (`49443684653`, commit `0c9009d`):** the smoke check, end-to-end and browser steps passed. The
  medical evaluation then got `HTTP 502 insufficient_credits`. Of 145 cases, 64 were service errors. The report also lists
  1 under-triage (`RULE-011`), 3 over-triage and 3 answered out of scope, and 0 critical failures. Those 7 are separate
  from the credit problem and still need review.
- **Still out of credit now:** a one-case run (`49673943349`, case `RULE-032`, 15 December 23:27 UTC) failed with the same error.
- **Failed, 13 December (`49139235022`):** a medicine answer showed no checked text before it finished.
- **Failed, 12 December (`48961589076`):** an answer omitted the ferritin value from an uploaded report.
- The logs of the other six failed runs were not read. Their failing step was browser streaming (4) or end-to-end (2).
- **Cancelled:** the two runs inspected (`49670330184`, `49636591333`) were cancelled from the repository owner's GitHub
  account, not by a timeout or the workflow. Automated sessions may act through that account, so who did it is unknown.
- Staging still serves `0c9009d`, not current `main`.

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

- The 12 and 13 December failures may recur: they were answer-behaviour failures, not credit failures.

### Decisions requiring human approval

1. Add credit to the AI account used by staging.
2. Merge `docs/release-sign-off-route` and `docs/claude-implementation-log`.

### Next milestone

**Planned, not started:** once credit is added, rerun Staging on `main`, then investigate any remaining failures,
starting with `RULE-011`.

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

### Review findings and responses

None received yet.
