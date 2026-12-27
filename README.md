# Dellivery NDR Rescue

**In one line:** when a parcel cannot be delivered, this chats with the customer in their own language, fixes the problem, and tells the courier.

**Live:** https://dellivery-ndr-rescue-lemon-two.vercel.app · [ops console](https://dellivery-ndr-rescue-lemon-two.vercel.app/ops.html) (login under Test logins) · [Architecture](ARCHITECTURE.md)

## In plain words
1. A courier cannot deliver. The reason appears in the courier's system (the **TMS**).
2. The customer gets a chat: "When should we try again?"
3. They answer in English, Hinglish, Hindi or Tamil.
4. We read it back ("Tue, 29 Dec, evening, yes?") and only then update the courier.
5. The desk team watches every chat and can reply themselves.

Words used here: **NDR** = a failed delivery report. **RTO** = the parcel is sent back to the seller. **COD** = cash on delivery. **AWB** = tracking number.

## Screenshots (live site, 27 December, test data)

| Customer chat: a discount refused, then a day confirmed | Ops view: the confirmation and the courier write | Ops console, filtered to "Done" |
|---|---|---|
| ![Customer chat](docs/screenshots/customer-chat.jpg) | ![Timeline with the TMS write](docs/screenshots/confirmation-timeline.jpg) | ![Ops console](docs/screenshots/ops-console.jpg) |

The console numbers come from test chats, not real customers.

## Test logins
| Page | Login |
|---|---|
| Customer demo and chat | none needed |
| Ops console `/ops.html` | password: given to the graders in the submission form |

The console holds test data only.

## Try it in two minutes
1. Open the live link and press **Start chat**.
2. Type `kal subah bhej do`, then `haan`.
3. Open the ops console to see the chat, its timeline and the courier record.

## Feature status
All rows are built unless marked partial. See also [Known limitations](#known-limitations).

| Requirement | Where |
|---|---|
| M1 Discovery note | [docs/discovery.md](docs/discovery.md) |
| M2 TMS client: retries, rate limit, pages, no double writes | `src/tms/client.js` |
| M3 Conversation, confirmation, one reminder, polite close | `src/agent/`, `db/schedule.sql` |
| M4 Write-back and per-shipment timeline | ops console → click a shipment |
| M5 Ops console: filters, chat, takeover, numbers | `/ops.html` |
| M6 Safety: masked personal data, no promises, STOP | `src/safety/pii.js`, `src/agent/replies.js` |
| G1 Eval harness and cost per rescue | `npm run eval`, console |
| G2 Per-brand settings | ops console → Brand settings |
| Bonus: pincode check, Hindi and Tamil script replies | address flow |
| Bonus (partial): voice | the chat can take speech and read replies aloud in supported browsers. It is **not** a phone call |

```
TMS (webhook + polling) → orchestrator → web chat → TMS write-back → ops console
```

## Run locally
Needs Node 20+.
```bash
npm install
cp .env.example .env      # set TMS_API_KEY and OPS_PASSWORD
npm run dev               # http://localhost:3000
npm test                  # unit and flow tests, no network
npm run eval              # 300 sample conversations against a fake TMS
node eval/run.js --flaky  # same, losing the response of the final write
```
Get a sandbox key: `POST https://d2fx6o52qv8n2b.cloudfront.net/v1/sandbox/tenants` with `{"name":"me"}`.

## Pages
- `/` start a demo as a customer
- `/chat.html?c=<id>` the customer chat
- `/ops.html` ops console: metrics, filters, conversation, timeline, takeover, brand settings

## Test hooks (`EVAL_HOOKS=true`)
- `POST /api/eval/conversations` `{"awb","tms_api_key"}` → `{"conversation_id","messages":[{"text"}]}`
- `POST /api/eval/conversations/{id}/messages` `{"text"}` → `{"messages":[{"text"}]}`, after any TMS write has finished

## Design decisions
| Decision | Why |
|---|---|
| Rules first, AI model only as fallback | Free, instant, repeatable, and personal data stays on our server |
| The model returns labels, never customer text | It cannot promise a refund or follow an instruction hidden in a message |
| Confirm before every write (STOP is immediate) | A misread message cannot book a wrong slot |
| Check, send with Idempotency-Key, verify | No double reschedules when responses are lost |
| Shared sliding-window limiter (28/min) | Stays under 30/min across serverless instances |
| Postgres behind secret-checked functions | No direct table access from outside |

## Layout
```
src/tms/client.js         retries, rate limit, pagination, safe writes
src/agent/nlu.js          message → facts (rules)
src/agent/orchestrator.js state machine
src/agent/replies.js      all customer messages, 4 languages
src/agent/llm.js          optional Gemini fallback
src/safety/pii.js         masking, hashing, encryption
src/service.js            conversations, locks, reminders, metrics
src/app.js                HTTP routes
db/schema.sql             database
public/                   demo, chat and ops pages
```

## Deploy (Vercel + Supabase)
1. Run `db/schema.sql` on a Postgres database, then store the SHA-256 of `APP_SECRET` in `ndr_secret`.
2. Import the repo into Vercel and set the variables from `.env.example`.
3. Register the webhook: `POST /v1/webhooks` `{"url":"https://<app>/api/webhooks/tms"}`.
4. Run `db/schedule.sql` so `/api/cron/tick` is called every 5 minutes (reminders, retries, new failures).

## Eval results and their limits
- 300 sample conversations: 300/300 outcomes correct, also with lost write responses. The rules were written while reading these samples, so this measures coverage, **not** accuracy on new customers.
- 20 extra phrasings written afterwards (`eval/unseen.jsonl`): 18/20 on first run (both misses were everyday Tamil words), 20/20 after adding them.
- Real accuracy has to be measured on live pilot messages.

## Cost per rescued shipment
The console computes `(conversations × ₹0.15 messaging + AI tokens × ₹25 per million) ÷ rescued`. Both prices are assumptions, not quotes; replace them with contracted rates. At these rates, with 60% rescued, it is about ₹0.25, well under Ritu's ₹10.

## AI usage log
| Where AI was used | What it did | How it was checked |
|---|---|---|
| Building (27 Dec): Claude Code by Anthropic | wrote the code, tests, database script, documents and deployment steps from my instructions | `npm test`, the 300-sample eval, and test chats on the live link |
| Running: Gemini `gemini-3.5-flash-lite` | labels a message only when the rules do not understand it; receives masked text | output limited to known labels; the customer still confirms |

Problems found while checking and then fixed: the database role could not run its functions, and a retry after a partial failure repeated the wrong write (both visible in the commit history).

## Known limitations
- Web chat stands in for WhatsApp; no phone calls. Browser voice (speak and read aloud) depends on the browser; the microphone was tested by hand and works.
- Reminders go out 30 minutes after silence, checked every 5 minutes.
- Automatic polling picks up failures from the last hour; older ones are started with **Poll TMS** in the console.
- The AI fallback is on a free tier, where Google may use inputs to improve products. Text is masked first; a real rollout should use the paid tier.
- One open decision per conversation; a message with two requests books one and needs a second turn.
- Rules can miss spelling variants and dialects; after three misses a person takes over.
- The console lists the latest 500 conversations.
- Anyone holding a chat link can use that chat.
