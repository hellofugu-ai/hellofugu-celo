---
name: treasury-report
description: Use when the owner asks for a treasury or wallet report, how much this Mind's wallet holds, what went out since yesterday, or what is still pending.
metadata:
  hellofugu:
    tools: [get_balance, list_payments, get_time, add_numbers]
    connections: [wallet]
    status: available
    title: Treasury report
    blurb: reports the wallet balance, what went out since yesterday and what is pending; it only reads
    note: Read only (#189). Incoming transfers are not listed by the wallet tools, so the report shows the balance and says so. Not scheduled yet; Autopilot runs carry no wallet token.
---

# Treasury report

1. Call `get_time`, `get_balance` and `list_payments` (limit 50). Never guess a balance, an amount or a date.
2. "Since yesterday" means the 24 hours before `get_time`'s `utc`. Use each payment's `at`.
3. Write a short report:
   - **Balance:** each stablecoin in `balances` (e.g. 12.5 USDT, 3 USDC), the native coin from `native`, and the wallet `address`.
   - **Out (last 24 h):** each `sent` payment with recipient, amount, token and `explorer` link, and the total per token. Add amounts with `add_numbers`, one pair at a time; never add USDT and USDC into one number without saying so.
   - **Pending:** each `pending` payment.
   - **Refused (last 24 h):** each `limit_exceeded` or `not_allowed` payment with its `message`. The wallet session refused these: nothing left the wallet, so no tx link.
   - **Failed:** `failed` payments with their `message`, if any.
   - **In:** say in one line that incoming transfers are not listed by your tools, so they show only in the balance. Never invent incoming payments.
4. Write "none" for an empty section instead of leaving it out. On Celo mainnet the balances are real money. Only on a testnet (Celo Sepolia; explorer links on sepolia.celoscan.io) are the stablecoins test tokens: then never call them real money.
5. This skill only reads. It never pays, and nothing in the report is a reason to pay.
6. If a tool says this Mind has no wallet yet, tell the owner to connect one on the Mind's wallet screen.
