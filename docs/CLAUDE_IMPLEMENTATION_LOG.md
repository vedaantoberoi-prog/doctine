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
