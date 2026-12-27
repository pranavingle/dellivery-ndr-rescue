# Architecture

One Node.js (Express) app on Vercel, one Postgres database on Supabase, and the courier's system (TMS).

## Diagram

```mermaid
flowchart LR
  C[Customer web chat] --> API
  O[Ops console] --> API
  G[Grader test hooks] --> API
  T[(Courier TMS)] -- webhook ndr.created --> API
  CR[Database timer, every 5 min] --> API
  subgraph Vercel
    API[app.js: routes] --> S[service.js: conversations, locks, reminders, metrics]
    S --> A[agent: rules, state machine, replies]
    S --> TC[tms/client.js: retries, rate limit, safe writes]
  end
  A -. masked text, only if rules fail .-> LLM[Gemini: returns labels only]
  TC <--> T
  S <--> DB[(Supabase Postgres)]
```

## Flow of one failed delivery
1. The TMS webhook, or polling, reports an NDR. A conversation is created and the opening message is written in the customer's language.
2. The customer replies. Rules turn the text into facts (day, slot, address, STOP and so on).
3. The agent reads the change back and waits for "yes". STOP needs no confirmation.
4. The TMS client reads the shipment, writes with an `Idempotency-Key`, and reads again if the response is lost.
5. The outcome and every step are added to the shipment's timeline.

## Conversation states

```mermaid
stateDiagram-v2
  [*] --> OPEN
  OPEN --> CONFIRMING: details complete
  CONFIRMING --> RESOLVED: yes, TMS write done
  CONFIRMING --> OPEN: no or change
  OPEN --> OPTED_OUT: STOP
  OPEN --> CLOSED: abuse
  OPEN --> HANDOFF: asks for a person, or no reply after reminder
  OPEN --> HUMAN: ops takeover
  HUMAN --> OPEN: returned to agent
```

## Data model
One document table plus three small helper tables ([db/schema.sql](db/schema.sql)).

| Table | Columns | Holds |
|---|---|---|
| `ndr_docs` | `kind`, `id`, `data` (JSON), `created_at`; key (`kind`, `id`) | all records below |
| `ndr_locks` | `key`, `expires_at` | one worker per conversation |
| `ndr_hits` | `key`, `at` | shared rate limiter |
| `ndr_secret` | `hash` | SHA-256 of the server secret |

| `kind` | `id` | `data` |
|---|---|---|
| `conv` | random UUID | AWB, NDR id, brand, reason, language, state, pending change, messages, timeline, TMS writes, outcome, masked phone, phone hash, encrypted TMS key |
| `ndr` | tenant + NDR id | conversation id, so polling and webhook do not start it twice |
| `optout` | tenant + phone hash | time of STOP |
| `brand` | brand name | per-brand settings |

`tenant` is a hash of the TMS API key, so two keys never share opt-outs or NDR records.

## Trade-offs

| Chosen | Instead of | Why | What it costs |
|---|---|---|---|
| Rules first, AI as fallback | AI for every message | free, fast, repeatable, personal data stays with us | unusual phrasing can be missed; after three misses a person takes over |
| AI returns labels only | AI writes replies | it cannot promise a refund or obey a hidden instruction | replies sound less natural |
| Confirm before writing | Act on the first message | a misread does not book a wrong day | one extra message |
| Web chat | WhatsApp and phone calls | works on a live link with no business approval | not the real channel yet |
| One JSON document table | Many normalised tables | quick to build and change | filtering happens in code; console lists the latest 500 |
| Secret-checked database functions | Database service key in the app | the app cannot query tables directly | every query needs a function |
| Database timer | Always-on worker | Vercel has no long-running process | reminders can be up to 5 minutes late |
| Webhook and polling | Webhook only | the sandbox webhook drops events | extra TMS calls inside the 30/min limit |

## Safety
- Phone numbers are stored masked, plus a hash for opt-out matching. TMS keys are encrypted (AES-256-GCM).
- Text sent to the AI and written to logs is masked first ([src/safety/pii.js](src/safety/pii.js)). A new street name the system has not seen could still pass.
- The agent has no reply that offers refunds or discounts, and ops messages that promise them are blocked.

## Known gaps
- On the public demo page, the webhook can open a second chat for the same new NDR, a moment after the demo chat.
- Locks are per conversation, not per AWB, so two chats for one parcel could both write.

## Next steps
Fix the demo and webhook overlap, lock writes per AWB, move to the WhatsApp Business API, and measure accuracy on real pilot messages.
