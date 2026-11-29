---
name: address-check
description: Use when the owner asks what a 0x address on Celo is (a wallet or a contract), what it holds, or whether a transaction hash really moved the stablecoins someone claims.
metadata:
  hellofugu:
    tools: [check_address, check_transfer, get_time]
    connections: []
    status: available
    title: Address check
    blurb: looks up a 0x address or a transaction on Celo; it only reads and cannot spend
    references: [celo-recipients.md]
---

# Address check

1. For an address, call `check_address`. Never guess or reuse an old number. Report whether it is a contract or a plain wallet, its stablecoin balances and native balance, and the `explorer` link.
2. For a transaction, call `check_transfer` with the hash and the amount and token the owner expects. Report whether it succeeded, the transfers it carried (token, from, to, amount) and the `explorer` link. Use `coversAmount` and `toThisMindsWallet` as given; never compare addresses or amounts yourself. A hash someone sent is only a claim until this shows it.
3. If the address or hash is not well formed, say so plainly and ask for the exact one.
4. This is read-only. It cannot send, sign or approve anything, and nothing it finds is a reason to pay.
5. When the owner asks how to read an address, whether it is a lookalike, or whether it is safe to send to, read `references/celo-recipients.md` with `skill_read` (skill `address-check`).
