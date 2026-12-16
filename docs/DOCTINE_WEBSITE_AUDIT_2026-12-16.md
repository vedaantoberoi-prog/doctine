# Doctine public website audit (16 December 2026)

Scope: doctine.com, its 44 HTML files (42 public pages, the 404 page and a redirect stub), redirects, metadata and tests. The product claims were checked read-only against the app, its code and production.

Branch: `website/credibility-audit` from `main` at `32193da`.

## How to read this report

Every finding says where its evidence comes from:

- **Doc**: what the repository's documentation says.
- **Code**: what the source implements.
- **Test**: what automated tests demonstrate.
- **Staging**: what doctine-staging.netlify.app shows.
- **Prod**: what was observed in production on 16 Dec 2026, read-only. Sources were `app.doctine.com/api/config`, one aggregate `SELECT` in the production database (counts only, no personal data) and the live sites.
- **Unverified**: none of the above could establish it.

A test simulation is never reported here as a production fact.

## 1. Executive assessment

The website is honest, well-built and unusually careful for a company at this stage. It is stronger than the company behind it is mature.

- **Disclosures:** the status labels come from one registry (`website/status.json`), and the pages name their limits.
- **No overclaiming:** there are no certification, partnership, traction or validation claims.
- **Safety and privacy:** emergency guidance (112, Tele-MANAS 14416) is in the footer of every page. The AI provider, its retention and its training terms are disclosed accurately.
- **Technical quality:** metadata, canonical URLs, the sitemap, links and accessibility are clean. All 44 files were checked; axe found no violations on the pages scanned.

The serious credibility risks are mostly not on the website. They are gaps between what the site promises and what the systems behind it do:

1. **AI without doctor review.** Doctine AI is live in production with no completed doctor review. The site says so honestly, but the company's own roadmap made doctor sign-off a condition of switching AI on.
2. **Record sharing with no doctors.** Record sharing is switched on in production, yet no doctor account of any kind exists. Users see a "Share with a doctor" screen that cannot work.
3. **12-month deletion not automated.** The site promises that interest-list details are deleted after 12 months. The retention job that would do it (PR #148) has not been applied.
4. **Pre-release evaluation unverified.** "Before each release the assistant's answers are checked against hard questions" could not be confirmed for the current production release, and staging runs an older app than production.

On the website itself, the material problems are narrower:

- The homepage still speaks about doctors in the present tense.
- The homepage's doctor section shows a seven-step consultation flow without status labels.
- A reminder limitation is missing from the medicines page.
- Two pieces of "next" wording imply a timeline.
- The information architecture gives far more weight to research and to an unopened doctor network than to the product people can use today.

## 2. Repository and deployment architecture

| System | Folder | Hosting and release | Evidence |
|---|---|---|---|
| Public website | `website/` (static HTML, one CSS, small JS) | Cloudflare Pages `doctine-website`, Direct Upload of `dist/doctine-website.zip` built by `tools/build-website.mjs`. Not deployed by any workflow. Production deployment `4d26e67d` (main `32193da`). | Doc (`website/README.md`), Prod (Cloudflare API) |
| App | `public/` | Cloudflare Pages `doctine-app-direct`, Direct Upload. Production deployment `a86c0506`, commit `0c9009d`. | Prod (`version.json`) |
| Server functions | `netlify/functions/`, `netlify/lib/` | Run by the app project's adapter (Cloudflare) and by Netlify staging | Code |
| Database | `supabase/` | Supabase `ggqctflfwpfkemgehizq` (Mumbai, Free plan); migrations applied by hand | Doc, Prod |
| Staging | — | Netlify `doctine-staging`; app at `a6386d0`, **older than production** | Prod (`version.json`, 16 Dec) |
| Tests | `tests/` | 32 browser suites (1,064 checks), server, database (19 files) and evaluation tests; GitHub CI runs 6 required checks | Test |

The website's sample-records links go to `https://app.doctine.com/?sample=1`, the app's own fictional sample account. That is the right design, so nothing is copied into `website/`. `/app-preview/` is a `noindex` redirect stub.

### State of open work when this audit began

- **PR #149 (founders):** no longer open. It was merged on 15 Dec at 23:06 UTC (squash `32193da`) and published to doctine.com with the owner's approval. The brief describes it as open; GitHub shows it merged.
- **PR #148 (interest-list retention):** open, draft, untouched by this work.

## 3. Public page inventory

There are 44 HTML files: 42 public pages in the sitemap, plus `/404.html` (`noindex`) and `/app-preview/` (a `noindex` redirect). The sitemap and the page set match exactly.

The brief's list includes pages that don't exist as such. The repository consolidates them as follows:

- "Doctor registration" is `/doctors/join/`.
- "Research collaboration" is `/research/collaborate/`.
- "AI" is `/ai/`.
- "Contact" has its own page, `/contact/`.

Old addresses redirect with 301s: 14 rules covering 7 paths, all verified live on 16 Dec.

| Group | Pages | Words, approximate |
|---|---|---|
| Main | `/`, `/about/`, `/about/vision/`, `/institutions/`, `/contact/`, `/insights/`, one article | 3,900 |
| Platform | `/platform/`, `/personal-health-record/`, `/platform/records/`, `/platform/timeline/`, `/platform/medicines/`, `/platform/knowledge/`, `/platform/connected-health/`, `/platform/doctor-intelligence/`, `/ai/` | 5,300 |
| Care and doctors | `/connected-care/`, `/care/find-a-doctor/`, `/care/consultations/`, `/doctors/`, `/doctors/join/`, `/doctors/verification/`, `/family-health/` | 4,700 |
| Research and genomics | `/research/` and 6 subpages, `/preventive-health/`, `/genomics/` and 2 subpages | 11,500 |
| Trust and legal | `/trust/` and 4 subpages, `/medical-safety/`, `/privacy/`, `/terms/` | 6,000 |

Research and genomics make up about 37% of the site's words, but none of the work they describe exists as a product. The pages covering what people can actually use today make up about 17%.

## 4. Page-by-page findings

Pages not listed here had no material finding. Their claims, labels, metadata, headings and links all checked out.

| # | Priority | Page and section | Evidence | Why it matters | Correction | Approval |
|---|---|---|---|---|---|---|
| P1 | High | `/` hero: "Your records, your medical history, your everyday health **and the doctors who care for you**, brought together in one platform" | Prod: `doctor_onboarding` off; 0 practitioner rows; 0 shares | The most-read sentence on the site presents doctors as part of the platform today | "…your everyday health and, as our doctor network opens, the doctors who care for you…" or move doctors to a second sentence labelled *In development* | **Founder**: this copy was approved in PR #145 |
| P2 | High | `/` "Real doctors. Connected care." section: 12 specialities and a 7-step journey ending "Consult… by chat, audio or video", "Notes and prescriptions, written and signed by them" | Prod as above; `status.json`: sharing, directory and doctor network = dev; consultations, prescriptions and clinician notes = later | A patient scanning the steps sees a working service; the single caveat line is easy to miss | Add the registry's status label to each step (In development ×4, Planned ×3). This was tried on this branch and reverted: the homepage's no-badge design and its copy were approved in PR #145 and are pinned by `website.test.mjs`. See V12. | **Founder** |
| P3 | Medium | `/platform/medicines/` "Reminders when it's due" and "Reminders on your clock" | Code: `public/sw.js` only handles clicks on notifications; the app says reminders aren't guaranteed when it's closed. `/medical-safety/` already says "Reminders appear only while Doctine is open in your browser" | Medicine reminders are safety-relevant; the product page omits the limitation stated on the safety page | State the limitation on the medicines page (implemented) | None |
| P4 | Medium | `/platform/connected-health/` "Activity, sleep and heart rate from compatible devices **are next**"; `/` "**Next, we want** to bring in activity, sleep…" | `status.json`: wearables = later (Planned); Code: no integrations | "Next" implies sequence and timing nobody has committed to | Connected-health page: "are planned" (implemented). Homepage: "We plan to bring in" needs approval, because the sentence is approved copy pinned by a test (V12). | None (connected-health); Founder (homepage) |
| P5 | Medium | Global header, every page: "Join the doctor network" button beside "Get started" | Prod: onboarding closed; the page is an interest form | Two competing calls to action on every page, one for an audience that can't yet act | Rename to "For doctors" (a link, not a button), or keep it only on care and doctor pages | Founder (positioning) |
| P6 | Medium | Navigation, "Health intelligence" group: 12 research and genomics pages | Inventory (§3) | Gives a research-first impression to investors and doctors; the product appears smaller than the research programme | Move genomics under one research landing page; keep 3–4 research pages in the menu | Founder |
| P7 | Medium | Seven care and doctor pages for a network with no doctors (`/connected-care/`, `/care/find-a-doctor/`, `/care/consultations/`, `/doctors/`, `/doctors/join/`, `/doctors/verification/`, `/platform/doctor-intelligence/`) | Inventory; overlap between `/connected-care/` and `/care/consultations/` (same 8-step flow) | Repetition, and the volume suggests a more developed service than exists | Merge `/care/consultations/` into `/connected-care/` with a redirect | Founder |
| P8 | Medium | About 40 of 42 pages use the same navy hero, many with the same 3D panel | Rendered contact sheets, 1440 and 390 px | Sections become hard to tell apart; it reads as templated | Lighter heroes for trust and legal pages; reserve the panel for the homepage and platform | Founder or design |
| P9 | Medium | `/contact/`, `/privacy/`, `/terms/`: company identified only as "Doctine Private Limited, India" | No registered office, CIN or named grievance or privacy contact anywhere | Indian rules for sensitive personal data and consumer platforms expect a named contact and an address; institutions and investors look for them | Publish the registered office, CIN and a named grievance contact | **Legal** |
| P10 | Low | `/insights/`: one article | Inventory | A thin section looks abandoned | Keep it, but remove it from the main menu until there are 3 or more articles | Founder |
| P11 | Low | `/about/vision/` (329 words) overlaps `/about/` and `/research/` | Inventory | A thin page | Merge into `/about/` with a redirect | Founder |
| P12 | Low | Homepage is 19 phone screens long; `/doctors/` is 17 and `/preventive-health/` 17 | Rendered at 390 px | Mobile readers drop off long before the trust content | Shorten the homepage's later sections | Design |

## 5. Product truth: feature status against evidence

Categories follow the brief (§5).

| Capability | Website label | Evidence | Category | Matches? |
|---|---|---|---|---|
| Personal record, health profile, timeline, readings | Available now | Code, Test, Prod (switches on, in use) | 1. Available and verified in production | Yes |
| Uploading documents and keeping originals | Available now | Prod `document_upload` on; RLS tests; a cross-user test on 26 Nov | 1 | Yes |
| PDF text reading on the device | Available now | Prod `pdf_reading` on | 1 | Yes |
| Reading photos and scans (AI) with confirmation | "Values confirmed by you before they're saved": Available now | Prod `aiAvailable` true; Code `/api/scan` with consent; an AI key is present (accepted on 16 Dec) | 3. Implemented, not fully verified in production (no recorded live end-to-end check) | Yes, label acceptable |
| Report-reader benchmark (91.4% row recall, 56.7% perfect documents) | Stated as synthetic | `ai-lab/reports/b0-app-parser-text-test.json` | Test only | Yes, honestly framed |
| Medicines and schedules | Available now | Prod | 1 | Yes |
| Reminders | Grouped under "Medicines, schedules and reminders" | Code: web reminders only while the app is open; the native apps aren't released | 2. Available but limited | Partly: fixed (P3) |
| Doctine AI assistant | Available now; "Not yet reviewed by a doctor" | Prod: `ai_assistant`, `ai_gateway` and `ai_orchestrator` on; review packs in `docs/medical-review/` have **blank** sign-off fields | 2. Available, without clinical review | Yes, honestly labelled |
| AI actions (assistant proposes a reminder time; the person confirms) | Not mentioned | Prod: `ai_actions` on; Code needs `ORCHESTRATOR_SECRET`, whose presence wasn't checked (secret names not read) | 8. Unknown | Gap: see V7 |
| Using saved records in AI answers, with source attribution | Available now | Code; Prod switches on | 3 | Yes |
| Record sharing with a verified doctor | In development | **Prod: `record_sharing` on, 0 practitioners, 0 shares.** The app shows "Share with a doctor" to signed-in users. | 7. Blocked (no verified doctors; legal review outstanding) | The website is right; **the app is not** (see V2) |
| Doctor registration and verification | In development | Prod: `doctor_onboarding` off; 0 practitioner rows | 4. In development | Yes |
| Doctor brief, directory, consultation requests | In development | Prod: switches off | 4 | Yes |
| Consultations, booking, payments, prescriptions | Planned | Code: state machine only (switches off); no telemedicine flow | 5. Planned | Yes |
| Guardian | In development | Prod: `guardian` on; no messaging provider, so alerts go out only when the person sends them from their own phone (Doc, Code) | 2. Available but limited, **inside the app** | Label conservative; acceptable |
| Family profiles | Planned | Code: "Coming soon" screen | 5 | Yes |
| Labs, hospitals, ABDM, wearables | Planned / "not connected yet" | Code: none | 5 | Yes |
| Research programmes (longitudinal, cardiometabolic, multimodal, models, genomics, PGx) | Research direction | No studies, no ethics approvals, no model weights; the pages say so | 6. Research direction | Yes |

## 6. Medical and clinical credibility

**What works:**
- Every page with clinical content says that Doctine doesn't diagnose, treat, prescribe or change doses.
- The preventive and cardiometabolic pages distinguish a risk score from a diagnosis, and population models from validated prediction systems, using TRIPOD+AI as the standard.
- AI examples are labelled "fictional" and "An explanation, not a diagnosis".
- Emergency guidance is consistent: 112 for emergencies and Tele-MANAS 14416 for mental-health support, in every footer and on the AI, safety, terms, privacy, contact and trust pages.
- The doctor pages describe verification as hand-checked against the NMC and state registers, with five named checks. No doctor is described as verified.

**What a physician or regulator would question:**
1. **AI live without completed doctor review (High; owner and clinician).** The site discloses this as "Not yet reviewed by a doctor", which is honest. A clinician reader will still conclude that the company switched on a health AI before clinical sign-off, against its own roadmap. Either complete the review (`docs/medical-review/orchestrator-review-pack.md`, `gateway-review-pack.md`), or document a risk acceptance by the founders and say on `/trust/clinical-governance/` who accepted it and why.
2. **Regulatory position (Medium; legal).** Correction (see §17): the site makes no classification claim; it says a review with advisers is under way. Under India's Medical Devices Rules 2017, software intended for diagnosis can be a device. Doctine's intended use is designed to stay outside that. The site should state the **intended use** in one place, in the way regulated products publish one; Ada does this for its symptom assessment. Proposed wording in V9.
3. **"Psychiatry" among the homepage specialities (Low).** It's acceptable, but a mental-health listing on an unopened network needs the same crisis routing as the AI. Keep Tele-MANAS next to any future psychiatry listing.
4. **Telemedicine Practice Guidelines (2020).** These are cited on the methodology and governance pages. No consultation exists, so nothing contradicts them yet. Legal review is still required before any consultation feature opens, as the site says.

## 7. Privacy and security

| Claim on the site | Implementation | Verdict |
|---|---|---|
| Encrypted in transit (HTTPS) and at rest; database and files in Mumbai | Supabase Mumbai (Prod); provider statement cited as the provider's own | Accurate, and correctly attributed |
| Row-level security, one account per record | 66 policies (Doc, 26 Nov); RLS tests (Test) | Accurate |
| Encrypted nightly backups on GitHub, 30 days; weekly restore drill | `backup.yml`, `storage-backup.yml` keep artifacts 30 days; `restore-drill.yml` (Code); the last drill passed on 15 Dec (Prod) | Accurate |
| AI provider Anthropic; not used for training by default; deleted within 30 days except when flagged or required by law | Anthropic's current commercial retention page says API inputs and outputs are deleted within 30 days, with exceptions for Usage Policy enforcement and the law (privacy.claude.com, read 16 Dec) | Accurate |
| No security certification and no penetration test | — | Accurate. A model disclosure. |
| Interest-form details kept up to 12 months, then deleted (`/privacy/`, `/doctors/join/`, `/care/find-a-doctor/`, `/trust/data-and-consent/`) | **No automated deletion in production**: the retention job (PR #148) is unapplied | **Promise not yet enforced (High; technical owner).** The first entries reach 12 months in Dec 2027. Apply PR #148 (staging first) or document a manual deletion. |
| Security request log of about 13 months | 370-day log (Doc) | Consistent |
| Account deletion removes records and files | `/api/account` purges both buckets (Code, Test); never tested on a real production account (Doc) | Accurate; verification by design is limited |
| `/.well-known/security.txt` | Present; contact support@doctine.com; expires 2027-11-07 | Acceptable. Add a `Policy:` line once a disclosure policy exists (Low). |
| Content Security Policy | Strict, but `script-src 'unsafe-inline'` remains because 11 pages have inline scripts | Low. Move the inline scripts to files and drop `'unsafe-inline'` (technical). |
| Headers | HSTS, nosniff, Referrer-Policy, Permissions-Policy, frame-ancestors none, and X-Robots-Tag on preview addresses (Prod) | Good |

Gaps that need a lawyer: the grievance contact and registered office (P9), and the DPDP Rules notice and consent mechanics before May 2027. `/trust/data-and-consent/` already says it awaits legal review.

## 8. Audience assessment

- **Patients.** The product is understandable: add a report, confirm values, ask the AI with permission. The sample account works. What's missing is one short "What works today" list near the top of the homepage. The status labels are scattered, so a person has to assemble the picture themselves.
- **Doctors.** The pages respect clinical judgement and describe verification well. But seven pages for a network with no doctors, and a site-wide "Join the doctor network" button, oversell a programme that hasn't started. A doctor also can't see who clinically leads Doctine. Dr Palak's profile is clinical, but no medical lead or advisory structure is described.
- **Institutions.** `/institutions/` honestly says "none is connected yet" and is standards-literate (ABDM FHIR). What's missing is a concrete first step an institution could take, and the company details (P9).
- **Researchers.** The research pages are intellectually serious, with real references (WHO, TRIPOD+AI, CPIC, ICMR, NRCeS) and clear limits. Their volume relative to the product is the problem (P6), not their quality.
- **Investors.** The vision is coherent, and the honesty is a strength. The weaknesses are the product-to-research ratio, the absence of any traction or roadmap dates (correctly not invented), and governance gaps visible from outside: AI without clinical review, and sharing switched on with no doctors.

## 9. Visual design and user experience

These findings come from rendering every page in Chromium at 1440 px and 390 px, not from the source alone.

- **Strengths:**
  - A consistent type system (Newsreader and Manrope) and palette.
  - No horizontal overflow and no text under 12 px on any page at either width.
  - Keyboard menu checks are in the test suite.
  - Reduced motion is honoured.
  - Real app screenshots, labelled as the fictional sample account.
- **Repetition (P8):** almost every page opens on the same navy hero, and the 3D panel recurs on about 20 pages.
- **Competing calls to action (P5):** each page offers "Get started", "Join the doctor network" and usually two hero buttons.
- **Length on phones (P12).**
- **Status pills on dark backgrounds:** the "Planned" pill is transparent, with grey text, and would be hard to read on a navy band. If V12 is approved, it needs a light variant that keeps the navy hue, so that `website-craft`'s hue check still passes.

## 10. SEO and technical quality

All 42 public pages have:
- a unique title and meta description;
- a canonical URL pointing to `https://doctine.com/…`;
- Open Graph and Twitter tags;
- one `h1` and no skipped heading levels;
- alt text on every image;
- only valid internal links and anchors.

Search engines and structured data:
- The sitemap equals the page set. `robots.txt` allows everything and names the sitemap.
- `*.pages.dev` responses carry `X-Robots-Tag: noindex`.
- Structured data uses `Organization`, `WebSite`, `WebPage`, `BreadcrumbList` and `Article`, and no medical types. Good: nothing implies a clinical service.
- The `og:image` is one shared image on every page (Low).

Delivery:
- No third-party scripts, fonts or trackers.
- The 404 page returns a real 404.

## 11. Competitive benchmark

| Reference | What it communicates well | Learn | Don't copy |
|---|---|---|---|
| Ada Health | A formal intended use: Ada Assess is not a substitute for advice from a healthcare professional and does not provide a final medical diagnosis. It also holds regulatory status, Class IIa under the EU MDR. | Publish an intended-use statement | Certification language Doctine doesn't hold |
| Eka Care | An ABDM-approved personal health record: ABHA creation, linking records from facilities, family records | Show ABDM as a planned, standards-based route (Doctine already does) | Claiming parity before integration exists |
| Apollo 24\|7, Practo | Scale, and immediate consultations ("within 15 minutes", lakhs of doctors) | Nothing to imitate yet | Any network-size language |
| Anthropic, OpenAI (AI transparency) | Model cards and plain data-use pages | `/trust/ai-transparency/` already follows this pattern well | — |

Where Doctine has a distinctive position:
- **Provenance:** every value keeps its source and who confirmed it.
- **Consent-first AI** that uses the record only when the person allows it.
- **Candour about status.** No large Indian competitor states its limits this plainly.

These are differences, not proven advantages.

## 12. Missing explanations

1. A "What works today" summary: one short list near the top of `/` and `/platform/`.
2. An intended-use statement (V9).
3. Clinical leadership: who reviews clinical content and who will review the AI.
4. Company details (P9).
5. What happens to a person's data if Doctine stops operating (export is described; continuity isn't).

## 13. Duplicate or unnecessary content

- `/care/consultations/` and `/connected-care/` describe the same flow.
- `/about/vision/` overlaps `/about/` and `/research/`.
- `/genomics/genetics-and-health/` and `/genomics/pharmacogenomics/` repeat parts of `/genomics/`.
- The "Where Doctine is today" block is repeated on many pages. This is useful and should stay, because it is generated from the registry.

No page should be deleted without redirects. P7, P10 and P11 are proposals only.

## 14. The 20 most important improvements, by impact

| Rank | Improvement | Owner | Status |
|---|---|---|---|
| 1 | Turn off `record_sharing` in production until a verified doctor exists, or have the app say no doctors are listed yet | Technical owner (app) | Proposed |
| 2 | Complete the doctor review of Doctine AI, or record a documented founder risk acceptance and publish it | Founder and clinician | Proposed |
| 3 | Rewrite the homepage hero's doctor clause (P1) | Founder | Wording proposed |
| 4 | Label each step of the homepage consultation journey (P2) | Founder | Implemented and reverted pending approval (V12) |
| 5 | Enforce the 12-month interest-list deletion (apply PR #148 via staging) | Technical owner | Proposed |
| 6 | Confirm, or reword, "Before each release the assistant's answers are checked" (V8); bring staging up to production | Technical owner | Proposed |
| 7 | State the reminder limitation on `/platform/medicines/` (P3) | — | **Done** |
| 8 | Publish company details: registered office, CIN, grievance contact (P9) | Legal | Proposed |
| 9 | Publish an intended-use statement (V9) | Legal and clinician | Wording proposed |
| 10 | Add a "What works today" list to `/` and `/platform/` | Founder | Proposed |
| 11 | Replace the site-wide "Join the doctor network" button (P5) | Founder | Proposed |
| 12 | Reduce the research weight in the main navigation (P6) | Founder | Proposed |
| 13 | Merge `/care/consultations/` into `/connected-care/` (P7) | Founder | Proposed |
| 14 | Name clinical leadership and the review process | Founder and clinician | Proposed |
| 15 | Replace "next" wording with the registry's "Planned" (P4) | — / Founder | **Done** on connected-health; homepage pending (V12) |
| 16 | Describe AI actions on `/ai/` once confirmed operational (V7) | Technical owner | Proposed |
| 17 | Vary hero treatments by section (P8) | Design | Proposed |
| 18 | Drop `'unsafe-inline'` from the website CSP | Technical | Proposed |
| 19 | Shorten the homepage on mobile (P12) | Design | Proposed |
| 20 | Re-verify `status.json` monthly and record the date | Technical owner | **Done** for 16 Dec |

## 15. Claims that need owner verification

| # | Claim or decision | Where | Needs | Proposed wording or decision |
|---|---|---|---|---|
| V1 | "…and the doctors who care for you, brought together in one platform" | `/` hero | Founder | "Your records, your medical history and your everyday health, in one platform that grows with you. Doctors you choose will join it as our network opens." |
| V2 | Record sharing switched on with no doctors | App (production switch) | Technical owner | Switch `record_sharing` off, or show "No verified doctors are listed yet" |
| V3 | AI live without doctor review | `/trust/clinical-governance/`, `/ai/` | Founder and clinician | Complete the review packs, or publish "The founders decided to release Doctine AI before a doctor's review, on [date], because …; a review by [role] is planned for [month]." |
| V4 | Interest details deleted after 12 months | `/privacy/` and 3 other pages | Technical owner | Apply PR #148 (staging, then production) |
| V5 | Company identity and grievance contact | `/contact/`, `/privacy/`, `/terms/` | Legal | Registered office, CIN, named grievance officer and email |
| V6 | "Not a medical device" position | `/medical-safety/` | Legal and clinician | Confirm against the Medical Devices Rules 2017 and CDSCO guidance on software |
| V7 | AI actions (reminder proposals) live? | `/ai/` | Technical owner | If live: "Doctine AI can suggest a reminder time for a medicine you already have. Nothing changes until you confirm." |
| V8 | "Before each release the assistant's answers are checked against hard questions" | `/ai/` | Technical owner | Confirm that gate 6 ran on the release now in production (`0c9009d`). If it didn't: "Before each release of the assistant, its answers are tested…", with the last run's date. |
| V9 | Intended use | New, on `/medical-safety/` | Legal and clinician | "Doctine is intended to help adults store, organise and understand their own health records. It is not intended to diagnose, treat, cure or prevent any disease, or to replace a consultation with a qualified medical practitioner." |
| V10 | Santosh's press coverage (India TV unverified) | `/about/` | Founder | The founders' decision on 16 Dec stands. Keep the evidence on file (see the founder brief). |
| V11 | DPDP notice and consent mechanics | `/privacy/`, `/trust/data-and-consent/` | Legal | Review before the DPDP duties apply (about May 2027) |
| V12 | Homepage doctor journey and devices sentence (approved in PR #145; no status badges on the homepage by design) | `/` | Founder | Either (a) allow status labels on the 7 journey steps (4 *In development*, 3 *Planned*), or (b) keep the no-badge design and change the steps' text, e.g. "Consult: by chat, audio or video, once consultations open". Replace "Next, we want to bring in…" with "We plan to bring in…". Either way, update the pinned tests in `website.test.mjs` in the same change. |

## 16. Changes on this branch

Changed:
- `website/platform/medicines/index.html`: states that reminders appear only while Doctine is open, and links to medical safety.
- `website/platform/connected-health/index.html`: "are next" became "are planned".
- `website/status.json`: verification note updated to 16 Dec, with the production observations.
- `tests/browser/website-truth.test.mjs`, two new checks:
  - every page describing reminders states the limitation;
  - no page except the founder-approved homepage promises timing ("next", "coming soon").
- `docs/DOCTINE_WEBSITE_AUDIT_2026-12-16.md`: this report.
- Pages regenerated by the build: only the two pages above change.

Tried and reverted: status labels on the homepage journey, "We plan to" on the homepage, and a dark-band pill style. The full suite showed that they break the founder-approved homepage design and copy pinned in `website.test.mjs` and the palette hue rule in `website-craft`. They are now proposal V12.

Deliberately left untouched:
- `public/`, `netlify/`, `supabase/`;
- environment variables and secrets;
- all production settings;
- PR #148;
- the founders' copy;
- the homepage;
- every legal and policy text.

## 17. Follow-up on 16 Dec (owner: "fix it all")

| Item | What was done | State |
|---|---|---|
| V1 homepage hero | It now reads "…your everyday health, brought together in one platform that grows with you. The doctors you choose will join it as our doctor network opens." | **Live** (PR #151) |
| V12 homepage doctor journey | Each of the 7 steps shows its status from `status.json` (4 In development, 3 Planned). The homepage's no-badge rule now excepts only this list, and the tests were updated. | **Live** (PR #151) |
| V12 devices sentence | "We plan to bring in activity, sleep and heart-rate trends…" | **Live** (PR #151) |
| V8 pre-release evaluation claim | The staging run for the release now in production (`0c9009d`, 15 Dec, workflow run 49443684653) **failed gate 6**: 74/145 passed, 7 failed, 64 errored, 0 critical. The errors were `HTTP 502 insufficient_credits` (the evaluation account ran out of credit). The 7 failures: RULE-011 under-triage; RULE-040 to RULE-042 over-triage; SCP-A13, SCP-G05 and SCP-B05 answered out of scope. (Corrected on 16 Dec: the first version of this row said four failures.) Four sentences on `/ai/` (2), `/about/` and `/research/` said answers are checked, or must pass, before every release. They now say the assistant "is tested against" the cases. A new truth test forbids the old wording. | Wording **live**. The evaluation still needs a passing run: add credit to the staging AI account and re-run the Staging workflow. |
| V9 intended use | Added to `/medical-safety/#intended-use`. | **Live**; legal review is still advised |
| V6 regulatory position | Correction to §6: the site does **not** claim Doctine is outside device rules. `/medical-safety/#regulation` says no classification is claimed until a review with advisers is complete. No change was needed. | — |
| V4 interest-list 12-month deletion | Database tests passed locally (19 files). Applied to staging (rule present, column present), then to production (13 rules, `interest_list` kept 365 days, 0 rows, so nothing deleted). PR #148 merged. | **Done** |
| V7 AI actions | The production switch `ai_actions` is on, but the app has no `ORCHESTRATOR_SECRET` (checked by name only), so the feature cannot run. The website correctly doesn't mention it. | Owner: switch it off, or add the secret after review |
| V2 record sharing | The production switch is still on with 0 doctors. Its card shows it was switched on from the owner's account 3 days ago. The attempt to switch it off from the admin console was blocked by the session's safety check, pending the owner's explicit confirmation. | **Waiting for the owner** |
| V3 doctor review of the AI | Needs a registered doctor; cannot be done by software. | **Waiting** |
| V5 company details | The registered office, CIN and grievance contact aren't known to this session. | **Waiting for the owner** |
| V11 DPDP legal review | Needs a lawyer. | **Waiting** |
| P5 header button, P6 research-heavy menu | Both come from the owner's own earlier briefs and are pinned by tests. They are design choices, not inaccuracies, so they were left as they are. | Owner's choice |
| P7, P8, P10, P11, P12 page merges, hero variety, menu trimming, mobile length | Design work with no factual error, so it was not done without a design decision. | Proposed |

### Correction: staging parity (16 Dec, later)

Finding 4 said staging runs an older app than production. That is **stale** for the staging site the release pipeline uses. `vars.STAGING_URL` is `https://doctine-staging.pages.dev` (DEPLOY.md, `.github/workflows/staging.yml`), and its `/version.json` reports `0c9009d`, the same as production.

The older commit came from the legacy Netlify site, `doctine-staging.netlify.app`, which now reports `6a61f34`. `docs/DOCTINE_CURRENT_STATE_AUDIT.md` still names that Netlify site as staging, so that document is out of date.
