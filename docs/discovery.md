# Discovery note: Dellivery NDR rescue pilot

## Users
| User | What they need |
|---|---|
| COD customer (English, Hinglish, Hindi, Tamil) | Fix a failed delivery in a few chat messages, in their own language. Be able to say no, or STOP. |
| NDR desk (40 people, lead: Fatima) | See every conversation, step in on the hard ones, stop doing routine calls. |
| Ops head (Ritu) | Fewer returns, proof of how many were rescued, cost per rescue. |
| TMS team (Karan) | An integration that respects 30 req/min and never double-books. |
| Brands | Their tone, no promises made in their name. |

## Today's process
1. Courier marks a failed attempt (NDR) with a reason.
2. The desk calls from a spreadsheet and reaches about 35%, often after the shipment is already marked for return.
3. An agent types the result into the TMS by hand.
4. Unreached shipments become RTO: ₹150-200 each.

The gap is **reach and speed**, not persuasion: most failures (not reachable, wrong address, no cash) are fixable if the customer can answer when it suits them.

## Success metrics
| Metric | Today | 4-week target | How it is measured |
|---|---|---|---|
| RTO rate on pilot brands | 31% | below 24% | TMS final status, pilot vs. holdout brands |
| Re-attempt success | not known | above 70% | delivered ÷ re-attempts we booked |
| Median time to resolve | hours to days | under 2 hours | first message to confirmed outcome |
| NDRs contacted within 30 min | not tracked (about 35% reached at all) | above 95% | `attempted_at` to first message |
| Cost per rescued shipment | desk salaries | under ₹10 | messaging + AI cost ÷ rescued |

Guardrails: double-booked re-attempts = 0, messages after STOP = 0, promises of refunds or discounts = 0.

"Rescued %" in the console means a confirmed re-attempt, address fix or prepaid switch. It is a **leading indicator**: a rescue only counts for the business when the parcel is delivered.

## Scope
- Five failure reasons, chat on a WhatsApp-style web page, four languages.
- Outcomes: re-attempt slot, corrected address (with pincode check and landmark), prepaid link, return (RTO), opt-out.
- One reminder, then hand over to the desk. Ops console with takeover and metrics.
- Per-brand tone, allowed actions and languages.

## Non-scope (and why)
- **Real WhatsApp Business API**: template approval takes longer than the placement; the web chat uses the same message flow.
- **Phone calls**: telephony setup and speech recognition in four languages is its own project. The web chat offers browser voice only.
- **Payment collection**: the TMS already sends the link.
- **Discounts or negotiation**: forbidden by the client.
- **Predicting which orders will fail**: needs outcome data we do not have yet.

## Assumptions to confirm with the client
- "Within 30 minutes" assumes polling plus webhook can run at 30 req/min. 2,000 events at 50 per page is 40 calls, so a full scan takes under 2 minutes.
- A return is marked only after the customer confirms once. We do not argue.
- Pincode validity and serviceability come from the TMS only.

## Risks
| Risk | Effect | Mitigation |
|---|---|---|
| Lost TMS response | Courier gets the shipment twice | Check shipment before writing, Idempotency-Key, verify after failure |
| Misunderstood message | Wrong slot booked | Read back the date and slot; write only after "yes" |
| TMS outage | Customer believes it is booked | Say it is **not** confirmed, hand to ops, retry |
| PII reaching an AI provider | Legal breach | Rules first; mask before any AI call; model returns labels only |
| Unknown phrasing or dialect | Customer stuck | Re-prompt, then human after three misses; review these weekly |
| TMS accepts a re-attempt after RTO | Returned parcel re-booked | Our agent hands such changes to a person |
| Fake or forwarded chat link | Someone else changes the order | Real rollout: send on the customer's verified WhatsApp number |

## Week 1 of a real rollout
One or two brands, with a holdout group left to the manual desk. Daily: reply rate, confirmation rate, handover reasons, every unclear message, any write failure, and a manual audit of 50 conversations against the TMS. Stop rule: any double booking or message after STOP.
