# Doctine design system

One visual language for the website (`website/`) and the app (`public/index.html`). Tokens live in
`website/assets/site.css` (website) and the `:root` blocks at the top of `public/index.html` (app); keep them in step.

## Positioning

- **Idea:** Personal health, connected.
- **Today:** a private personal health record (profile, reports, prescriptions, medicines, dose history) and an
  assistant that explains it, using the person's own records when they allow it (not yet reviewed by a doctor).
- **Direction:** record → understanding → verified doctors → consultations whose approved notes return to the record.
  Verified doctors are *In development*; consultations and connected records are *Planned*, wherever they appear.
- **Voice:** calm, precise, plain international English. No superlatives, no invented numbers, no clinical claims.
  Say what works; label what doesn't; deny rather than imply ("doesn't replace your doctor").

## Colour

| Token | Hex | Use |
|---|---|---|
| Midnight Navy | `#101C2B` | headings, primary buttons, dark bands, logo tile |
| Charcoal | `#222A34` | body text (12.9:1 on ivory) |
| Warm Ivory | `#F3F1EB` | page background |
| White | `#FFFFFF` | cards, inputs |
| Muted Sage | `#527D76` | accents, rules, icons, progress fills. **Not for small text** (4.1:1 on ivory) |
| Sage Deep | `#3F6660` | links and sage-coloured text (5.7:1 on ivory) — added because Muted Sage fails AA for text |
| Sage Wash | `#E0ECEA` | tinted panels, "available" labels |
| Silver Mist | `#D8DEE6` | lines, borders |
| Slate | `#5B6673` | secondary text (5.2:1 on ivory) |
| Amber wash / ink | `#F6EEDE` / `#6B4A0C` | "in development" labels only |

Dark mode uses `#0C1520` background, `#142131` surfaces, `#DAE2EC` text and `#8DB5AE` for sage text.
No decorative gradients, no bright greens or saturated blues. Red is reserved for emergencies and errors.

- **One hue per family.** Every shade of a colour keeps its family's hue: navy/slate 213°, sage 170°, amber 40°,
  red 8° (within 1.5°, the limit of 8-bit colour). Warm Ivory is the page ground and stands alone. New shades change
  lightness and saturation only. Checked by `tests/browser/website-craft.test.mjs`. (The website moved to these
  values in December 2026; the app's matching tokens follow in its next release.)
- **Eased fades.** The only gradients are the shades over the 3D scene and the demo panels; they use many eased stops
  (smoothstep), never a straight two-stop ramp, so there is no visible band where the fade starts or stops.
- **Shadows take the background's hue.** `--shadow-rgb` is a deep shade of the surface the shadow falls on (warm on
  ivory, navy on the dark band and the scene, sage on sage panels); never black or grey.
- **Translucent layers paint as one.** A translucent fill stops at its translucent border (`background-clip:
  padding-box`), so the two don't double up where they overlap.

## Type

- **Newsreader** (500/600, optical sizing): page and section headlines only.
- **Manrope** (400/500/600): everything else, including card titles (`h3`) and all product UI.
- Both are served by the sites themselves (`website/assets/fonts/`, `public/fonts/`; SIL Open Font License 1.1), never from Google Fonts, so no third party sees a visit. Latin and Latin Extended subsets.
- Numbers in records use `font-variant-numeric: tabular-nums` (`.num`).
- Scale: h1 `clamp(2.35rem, 6vw, 4rem)`, h2 `clamp(1.75rem, 3.4vw, 2.5rem)`, h3 1.25rem, body 1.0625rem/1.62,
  small .9375rem, eyebrow .8125rem uppercase +.09em.

## Logo

The mark is a rounded navy tile with an open "D" and a single point: a record, and the point it connects to.
It has no cross or heart, works at 16px, and has a one-colour version.

- `website/assets/brand/doctine-mark.svg` (colour), `doctine-mark-mono.svg` (one colour, `currentColor`),
  `doctine-wordmark.svg` (mark + Fraunces wordmark). Favicon: `website/favicon.svg`.
- Colours: tile `#101C2B`, D `#F3F1EB`, point `#8DB5AE`. On dark backgrounds the tile gets a `#3A4C63` outline.
- Keep at least half the tile's width clear around it. Don't recolour the point, rotate, or add effects.

## Space, shape, elevation

- 4px base: `--s1` .25rem … `--s9` 6.5rem. Sections: 4.5rem (mobile) / 6.5rem (desktop) vertical padding.
- Radius: 8px (small controls), 14px (notices, menus), 22px (cards), pill (buttons, labels).
- One shadow (`--shadow`) for floating things only: the record illustration and menus.

## Components (website)

| Component | Class | Notes |
|---|---|---|
| Button | `.btn`, `.btn.ghost`, `.btn.sm` | ≥48px tall (40px for `.sm`); full width under 480px |
| Status label | `.status.now` / `.dev` / `.later` | the only way to describe availability |
| Feature card | `.feature` | icon (line, 1.6 stroke), h3, one short paragraph |
| Split section | `.section` + `.split` | heading left, content right on desktop; stacked on mobile |
| Dark band | `.band` | one per page at most |
| Notice | `.notice`, `.notice.urgent` | safety and emergency messages |
| Layers | `.layers` / `.layer` | the vision; each row carries a status label |
| Walkthrough | `.connect` / `.cp` | homepage "how Doctine connects": four panels, tabs with script, each with a status label and fictional data |
| Long-form | `.page-head` + `.prose`, `.table-wrap` + `.stack-table` | policies; tables stack under 560px |
| Header / footer | `.site-head`, `.menu`, `.site-foot` | identical on every page (checked by `tests/browser/website.test.mjs`) |

## App conventions

- Tokens: `--navy --text --card --hover --tealtx --teal --tealbg --bg --line --mute` map to the palette above
  (the `teal*` names are historical and now hold the sage values).
- Navigation shows only sections that work. Icons are 18px line icons (`NAVI`), never emoji.
- States: `.warn` (amber) for limits and notices, `.err` (red) for failures, empty states are a single sentence in
  `--mute` with the next action as a button. Loading is said in words ("Saving…").
- When a capability isn't switched on (`aiOff()`), say so before the person tries it, and hide shortcuts that lead
  nowhere.

## Details

- Button and label text never wraps (`white-space: nowrap`); layouts change columns before a label would need to.
- Code and monospace text use slashed zeros. Highlights (`mark`) reach a little past their words on both sides.
- An opening quote mark at the start of a line hangs outside the text edge (`.hang`); use curly quotes.
- Urgency is said in words and shape, never colour alone: urgent notices carry an "Emergency" label with an icon and
  a heavier left edge.
- Full-height sections use `svh`, never `vh`, so pages don't jump when a phone's toolbar moves.
- Light weights (under 400) are never used for text under 18px.
- Motion never drops below 24 frames a second: the 3D scene lowers its resolution step by step and, if it still can't
  keep up, stops and shows its still picture.
- Every page has a description, canonical link, Open Graph and Twitter tags, and the 1200×630 preview image.

## Accessibility

- Text contrast ≥ 4.5:1; large text and UI ≥ 3:1 (see the table above).
- Visible focus ring: 3px sage outline, 3px offset (white on dark sections). It is never removed, and focusing never
  changes an element's shape.
- Tap targets ≥ 40px; no horizontal scrolling from 320px up (tested).
- `prefers-reduced-motion` disables smooth scrolling and transitions.

## Institutional components (December 2026)

- **Tabbed explorers** (`[data-tabs]` + `.seq-tabs`/`.seq-panel`, driven by `website/assets/demos.js`): step-by-step
  explanations such as the consultation journey, the DNA explainer, the architecture and the report reader. Every
  panel is readable without script; with script one panel shows at a time. Tab labels are one or two words so they
  never wrap; the panel heading carries the full title. Each step that describes a capability carries its status.
- **Research programme grid** (`.prog-grid`): one card per programme, status first, then the question it asks.
- **Readouts** (`.kv`): label and value rows with tabular numbers, for fictional examples and measured results.
- **References** (`.refs`): numbered, with the source's domain visible; only checked links, never invented ones.
- **Have / not yet** (`.two-col`): what exists beside what remains unbuilt, on every research page.
- **Navigation**: long groups open as a two-column panel centred under the navigation.
- **Research pages** follow one structure: question, why it matters, what is known, data needed, limits, what
  Doctine has and hasn't built, validation required, references, and a status label.

## Next generation (December 2026)

Fewer, larger ideas per page; one promise per section; real product screens instead of illustrations.

- **Display type**: `.display` (heroes, up to 6rem) and `.display-2` (section headlines, up to 3.75rem); `.kicker` for the
  one or two sentences under them. Sentences stay short; body text keeps its 17px size.
- **Roomy sections** (`.section.roomy`): 6rem / 9rem vertical padding for the homepage story and landing pages.
- **Manifesto** (`.manifesto`): one centred sentence and a kicker.
- **Showcase** (`.showcase`, `.flip`): words and `.points` beside a real screen in a `.device` frame (`.wide` for desktop).
  Screens come from the real app's fictional sample account (`website/assets/product/`, captured from `public/` in
  sample mode) and always carry the caption "The real app, showing its fictional sample account."
- **Rail** (`.rail`): the platform's six stages in order, each with its status label.
- **Pillars** (`.pillars`): principles as ruled columns, not cards.
- **Specialities** (`.specs`): a typographic index; **journey** (`.journey`): a numbered sequence, one line each.
- **Audiences** (`.audiences`): four routes (individuals, doctors, institutions, researchers).
- **Forms** (`.form`, `assets/interest.js`): only the two interest forms (doctor network, consultation updates), posting to
  `https://app.doctine.com/api/interest`. Hidden without script, where an email address is shown instead. Every field has
  a label, errors are announced next to the field (`aria-invalid` + `aria-describedby`), and success is shown only when
  the server confirms the save.
- **Navigation**: four groups (Platform, Care, Research, Company), five to eight items each; header action "Get started";
  doctors' action "Join the doctor network". Every other page is linked from its parent and the footer.

## Brand transformation (15 December 2026)

**Positioning.** "Your health, connected." One connected health journey: from records to understanding, from understanding to care, and from care to a clearer picture over time. Five pillars: complete health record; personal health intelligence; real doctors and connected care; family and connected health; the future of health intelligence.

**Marketing versus transparency.** The homepage and the platform page carry no status badges. Status detail lives where a visitor needs it: per-feature lists on product pages, one "Where Doctine is today" panel per page (generated from `website/status.json`, grouped Available today / Being built / Planned / Research), and the trust centre. Material disclosures are never removed; they are placed in context (for example "Consultations aren't open yet." beside the care journey).

**Navigation.** Four groups (Platform, Care, Our vision, About) with two primary actions: Get started and Join the doctor network. Trust, legal and technical documentation sit in the footer and the trust centre.

**Type and colour.** Newsreader for display, Manrope for text; navy #101C2B, ivory #F3F1EB, sage #527D76, champagne accent. Shadows are tinted navy, never black; every shade keeps its hue.

**Components added.** `.converge` (scattered information filing into one record; CSS only; reduced motion shows the end state), `.eco` (the platform as one system, SVG with linked nodes and visible focus), `.spec-grid` (specialities as a typographic index, never a directory), `.signals`, `.pillar-row` (numbered editorial rows), `.avail` (the availability panel), `.chat-demo` with `.chat-unsure` (a labelled, fictional worked example that shows its uncertainty).
