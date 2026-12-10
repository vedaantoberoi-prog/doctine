# Streamed answers (since 2026-12-05)

The assistant's answer is generated as a real stream from Anthropic and shown to the person as it is released. Releasing is separate from generating: Doctine decides, before the model is called, whether text may be shown while it is being written.

## Path

Browser (`fetch` POST with `Accept: text/event-stream`, `stream: true`)
→ `/api/chat` (Cloudflare Pages Function, `functions/api/[[path]].js` → `netlify/functions/chat.mjs`)
→ sign-in, validation, rate limit, AI switch
→ emergency rules (`safety.mjs`)
→ healthcare scope (`scope.mjs`), with fixed replies for out-of-scope messages sent as plain JSON
→ the person's records, when allowed and needed (`context/patient.mjs`)
→ the release policy (`release.mjs`)
→ the Anthropic Messages API with `"stream": true` (`stream.mjs`, one request; no SDK, no second integration)
→ the output checks (`guard.mjs`: patterns while streaming; patterns and a small-model check on the whole answer)
→ Doctine's own server-sent events → the page (`readAnswerStream` in `public/index.html`)
→ saved chat, only with the person's "Save my chats" consent, and only once the answer is complete.

## Release policy

| Policy | Used for | What the person sees |
|---|---|---|
| `stream` | General health education ("What is TSH?") | Each complete sentence, once the pattern check has passed on everything written so far. The unfinished sentence is always held back. |
| `hold` | Emergencies, the person's own records, medicines and doses, personal symptoms, children, pressure to act as a doctor, higher-risk wording (`HIGH_RISK` in `release.mjs`) | Progress only ("Doctine is preparing your answer", "Checking the answer before showing it"), then the checked answer. |
| `hold`, by section | Medicines, doses and personal symptoms when no saved records were sent and there is no child, emergency or pressure (`sectioned` in `releasePolicy`) | Progress first; each finished `## ` section appears once the rules AND the model check passed on everything up to it ("Checking the next part before showing it"); the last section comes with the final whole-answer check. A flagged section is never shown: generation stops, anything shown is withdrawn, and the answer is rewritten. |
| emergency | Any message the emergency rules flag | Doctine's fixed 112 guidance first (a `notice` event, before the model is called), then the held answer. |

If the pattern check fails while streaming, release stops, generation is cancelled, the shown text is withdrawn (`reset`) and the answer is rewritten once (else Doctine's fixed safe answer). The whole-answer model check then runs on every finished answer; for a streamed answer this happens after the text was shown, so a flag there also withdraws and replaces it. This is why only education questions stream.

## Events (`v: 1`)

Every event carries `v` and `request_id`. Nothing carries patient context, instructions, thinking, tool arguments or provider metadata.

| Event | Data |
|---|---|
| `start` | `policy`, `client_turn` (echo of the page's id for this answer), `scope` |
| `status` | `stage`: `writing` / `checking_answer` |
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
