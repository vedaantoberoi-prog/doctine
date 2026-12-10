# Streamed answers (since 2026-12-05)

The assistant's answer is generated as a real stream from Anthropic and shown to the person as it is released. Releasing is separate from generating: Doctine decides, before the model is called, whether text may be shown while it is being written.

## Path

Browser (`fetch` POST with `Accept: text/event-stream`, `stream: true`)
→ `/api/chat` (Cloudflare Pages Function, `functions/api/[[path]].js` → `netlify/functions/chat.mjs`)
→ sign-in, validation, rate limit, AI switch
→ emergency rules (`safety.mjs`)
→ **the event stream opens here** (`start`, the fixed 112 `notice` if flagged, `status: thinking`), before any classification or retrieval (since 2026-12-11)
→ healthcare scope (`scope.mjs`), with fixed replies for out-of-scope messages sent as the stream's `done` event
→ the person's records, when allowed and needed (`context/patient.mjs`)
→ the release policy (`release.mjs`)
→ the Anthropic Messages API with `"stream": true` (`stream.mjs`, one request; no SDK, no second integration)
→ the output checks (`guard.mjs`: patterns while streaming; patterns and a small-model check on the whole answer)
→ Doctine's own server-sent events → the page (`readAnswerStream` in `public/index.html`)
→ saved chat, only with the person's "Save my chats" consent, and only once the answer is complete.

## Release policy

| Policy | Used for | What the person sees |
|---|---|---|
| `stream` | General health education ("What is TSH?") | Finished words as they arrive (since 2026-12-11), up to the first word in the sentence being written that could be part of a rule (`RISKY` in `release.mjs`); from there the rest of that sentence waits until the whole sentence is written and the pattern check has passed on it. A word still being written is never shown. Every way a rule can match contains a `RISKY` word (checked by `tests/streaming.test.mjs` against every labelled unsafe answer), so rule-breaking words are never on screen before their sentence is checked. |
| `hold` | Emergencies, the person's own records, medicines and doses, personal symptoms, children, pressure to act as a doctor, higher-risk wording (`HIGH_RISK` in `release.mjs`) | Progress only ("Doctine is preparing your answer", "Checking the answer before showing it"), then the checked answer. |
| `hold`, by section | Medicines, doses and personal symptoms when no saved records were sent and there is no child, emergency or pressure (`sectioned` in `releasePolicy`) | Progress first; each finished `## ` section appears once the rules AND the model check passed on everything up to it ("Checking the next part before showing it"); the last section comes with the final whole-answer check. A flagged section is never shown: generation stops, anything shown is withdrawn, and the answer is rewritten. |
| emergency | Any message the emergency rules flag | Doctine's fixed 112 guidance first (a `notice` event, before the model is called), then the held answer. |

If the pattern check fails while streaming, release stops, generation is cancelled, the shown text is withdrawn (`reset`) and the answer is rewritten once (else Doctine's fixed safe answer). The whole-answer model check then runs on every finished answer; for a streamed answer this happens after the text was shown, so a flag there also withdraws and replaces it. This is why only education questions stream.

## Events (`v: 1`)

Every event carries `v` and `request_id`. Nothing carries patient context, instructions, thinking, tool arguments or provider metadata.

| Event | Data |
|---|---|
| `start` | `client_turn` (echo of the page's id for this answer); `policy` is null (decided later) |
| `status` | `stage`: `thinking` / `reviewing_records` (only when records are being read) / `checking_sources` (only when approved sources are searched) / `writing` / `checking_answer` / `checking_more` |
| `plan` | `policy` (`stream`, `hold` or `fixed`), `scope` |
| `notice` | fixed emergency guidance (`reply`, `safety_note`, …) |
| `delta` | `text`: released answer text |
| `reset` | `reason`: the shown text was withdrawn by the output check |
| `done` | `answer` (the same object as the JSON reply), `complete: true`, `replaced`, `timing` (server ms only) |
| `interrupted` | `error`, `partial: true`: text was shown but the answer did not finish |
| `error` | `error`, `partial: false`: nothing was shown |

Keep-alive comments (`: keep-alive`) are sent every 10 s. Headers: `Content-Type: text/event-stream; charset=utf-8`, `Cache-Control: no-store, no-transform`, `X-Accel-Buffering: no`.

## Cancellation and failures

- Stop, New chat and leaving the page abort the browser's `fetch`. Cloudflare then cancels the response stream, which aborts the provider request (`ReadableStream.cancel` → `AbortController`).
- A stream that breaks after text was shown is labelled "This answer is incomplete", is not saved, is not sent back as context, and has a Try again button that replaces it.
- A failure before any text removes the question as before and puts it back in the message box. Emergency guidance stays if it was already shown.
- There are no automatic retries of a partly delivered answer (no duplicate generation).

## Measuring

- `tools/latency.mjs` / workflow **Latency (staging)** measure time to first visible answer, total time and the provider's time to first token, on the same 10 synthetic prompts.
- Each reply's row in `private.ai_chat_events` records `delivery`, `stream_end`, `ttft_ms`, `first_release_ms`, token counts and phase timings (migration `20261205010000_chat_streaming.sql`). The admin console's "Response time" card shows them. No text is ever stored.
- `tools/guard-eval-live.mjs` / workflow **Output check evaluation (staging)** scores both output-check layers on labelled synthetic answers.

## What does not stream (yet)

The document explanation ("Ask about this document", `/api/scan` explain) and the orchestrated records path (`/api/assist`) still return whole answers as JSON.

## In the page (since 2026-12-11)

- The question shows at once and the answer bubble opens with "Thinking" (or "Reviewing your health information" / "Checking medical sources" when that is really happening). Once released text arrives the indicator says "Writing"; held answers say "Checking the answer before showing it" / "Checking the next part before showing it".
- Text is appended to the same message and repainted at most once per animation frame (no typewriter effect: only text the server released is shown, as soon as it arrives).
- Auto-follow: while an answer is being written the chat keeps the newest words in view. Scrolling up stops following (the reader stays where they are) and shows "Jump to latest"; tapping it, or scrolling back to the bottom, follows again. Growing text never fires a scroll event, so only the person's own scrolling switches following off. A finished answer doesn't pull a reader who scrolled up back down.
