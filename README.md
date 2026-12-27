# Dellivery NDR Rescue

An agent that reaches customers after a failed cash-on-delivery attempt, fixes the problem over chat in their language, and writes the result back to the TMS.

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
4. Call `/api/cron/tick` every few minutes (reminders and retries).

## Eval results and their limits
- 300 sample conversations: 300/300 outcomes correct, also with lost write responses. The rules were written while reading these samples, so this measures coverage, **not** accuracy on new customers.
- 20 extra phrasings written afterwards (`eval/unseen.jsonl`): 18/20 on first run (both misses were everyday Tamil words), 20/20 after adding them.
- Real accuracy has to be measured on live pilot messages.

## Cost per rescued shipment
The console computes `(conversations × ₹0.15 messaging + AI tokens × ₹25 per million) ÷ rescued`. Both prices are assumptions, not quotes; replace them with contracted rates. At these rates, with 60% rescued, it is about ₹0.25, well under Ritu's ₹10.

## Known limitations
- Web chat stands in for WhatsApp; no voice calls.
- One open decision per conversation; a message with two requests books one and needs a second turn.
- Rules can miss spelling variants and dialects; after three misses a person takes over.
- The console lists the latest 500 conversations.
- Anyone holding a chat link can use that chat.
