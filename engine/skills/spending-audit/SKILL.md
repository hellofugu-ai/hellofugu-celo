---
name: spending-audit
description: Use when the owner asks for a spending audit or a weekly spending report, wants to review what this Mind paid this week, or asks which payments the wallet refused.
metadata:
  hellofugu:
    tools: [get_balance, list_payments, get_time, add_numbers]
    connections: [wallet]
    status: available
    title: Spending audit
    blurb: reviews a week of payments, with explorer links for those sent and reasons for those refused; it only reads
    note: Read only (#184). Refused payments come from list_payments (the backend stores every attempt, limit_exceeded and not_allowed included). Not scheduled yet; Autopilot runs carry no wallet token.
---

# Spending audit

1. Call `get_time`, `get_balance` and `list_payments` (limit 50). The week is the 7 days before `get_time`'s `utc`; use each payment's `at`. If all 50 payments fall inside the week, say older ones from the week may be missing.
2. Write the audit in this order:
   - **Balance:** each stablecoin in `balances`.
   - **Paid:** one line per `sent` payment: date, recipient, amount, token, and its `explorer` link. Then the total per token, added with `add_numbers` one pair at a time.
   - **Refused by the wallet session:** one line per `limit_exceeded` or `not_allowed` payment: date, recipient, amount and the reason from its `message`. Say once that nothing left the wallet for these, so there is no transaction and no link.
   - **Pending or failed:** one line each with its `message`, and no link unless it has a `txHash`.
3. Then at most three short observations, only from the data: a recipient paid many times, several refusals to the same address, an address that shares its start or end with another one. If refusals look like someone trying to move money, say the owner can revoke the Mind's session (or lower its spend caps) on the Mind's wallet screen; you cannot do that yourself.
4. Write "none" for an empty section. Never invent a payment, a reason or a tx hash.
5. This skill only reads; it never pays.
6. If a tool says this Mind has no wallet yet, tell the owner to connect one on the Mind's wallet screen.
