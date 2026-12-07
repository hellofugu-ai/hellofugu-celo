---
title: FAQ
description: Answers about security, data processing, model training, wallets and funds, taken only from what HelloFugu's code does.
---

## Security

### Can the AI pay someone the owner did not approve?
No money tool runs without the owner's approval, unless the owner set a payment rule (up to an amount, to addresses the owner listed); swaps, bridges, top-ups and paid requests always ask. Even after approval, the Mind spends through a session key whose daily caps per stablecoin, contract allowlist and expiry are held by the owner's Altana wallet on chain, so a payment over the cap or to a contract off the list is refused. See [Wallet, limits and approvals](https://docs.hellofugu.xyz/wallet-and-approvals).

### How are API keys stored?
Encrypted with AES-256-GCM, bound to the owner and the key's name. They are never returned by the API, never put in prompts, and filled in only by the tool for the hosts the owner listed. See [Connections and keys](https://docs.hellofugu.xyz/connections).

### How are sessions stored?
Only the SHA-256 hash of the session token is stored. The cookie `hf_session` is `HttpOnly`, `SameSite=Lax` and `Secure` on the hosted demo. State-changing requests from an origin HelloFugu does not list are refused (`403 bad_origin`).

### Has the repository been checked for leaked keys?
Yes. On 13 Nov 2026 the full git history (all branches) was scanned for key-shaped strings. None were real: the matches were test fixtures and placeholder Telegram tokens. Postgres credentials in the repository are for local development only.

### Can someone else read my Mind or my runs?
Every route checks that the signed-in user owns the Mind or run. Another user's Mind answers `404`, never `403`, so ids cannot be probed.

## Data processing

### What does HelloFugu store?
Chat history, the Mind's memory of its owner, encrypted keys, payments, and the proofs behind verified replies. The full table is on [Privacy](https://docs.hellofugu.xyz/privacy).

### Does the verification proof contain my conversation?
No. It holds signatures, hashes and Intel's TDX quote only, never the conversation text.

### How do I delete my data?
Deleting a chat hides it at once, asks the engine to forget it, and removes it for good after 30 days. Memory can be edited or cleared in the Mind's settings. Guest accounts are deleted with all their Minds after 7 days.

### Who sees my prompts while the model runs?
Nobody outside the TEE: not the cloud provider, not the model host, not NEAR AI. HelloFugu's own backend does keep the chat, so the Mind can continue it.

## Model training

### Does HelloFugu train models on my data?
No. HelloFugu does not train or fine-tune any model. Replies come from models on NEAR AI Cloud, called inside a TEE.

### Which models are used?
`z-ai/glm-5.3-flash` by default, `deepseek-ai/DeepSeek-V4.1-Flash-1017` for reasoning and `Qwen/Qwen3-Embedding-0.6B` for memory, all on NEAR AI Cloud. See [The agent](https://docs.hellofugu.xyz/agent).

## Wallet & funds

### Is real money involved?
Yes. Since 7 December 2026 HelloFugu runs on Celo mainnet: credits, the Mind's payments and x402 purchases use real USD₮ and USDC. Every money move waits for the owner's approval unless the owner set a payment rule, the session's on-chain caps bound what the Mind can spend, and the Credits contract caps each charge at $2 and each account at $20 a day by default. HelloFugu was first tested on Celo Sepolia (testnet), whose tokens have no value. See [Hackathon phase](https://docs.hellofugu.xyz/hackathon-phase).

### Who holds the Mind's wallet?
The owner. A Mind spends from its owner's Altana smart agentic wallet, whose admin is the owner's passkey. HelloFugu stores only the session key the owner granted, encrypted, so it cannot raise a cap, add a contract or move funds outside the session. The owner can revoke the session in one transaction. See [`apps/be/src/wallets.ts`](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/apps/be/src/wallets.ts).

### What happens to funds when a Mind is deleted?
Nothing: the wallet and its funds stay the owner's. The session HelloFugu kept for that Mind is deleted with it.

### How is a reply paid for?
The owner tops up prepaid credits with USD₮ or USDC into the Credits contract. After each reply, the backend charges what the engine measured (tokens times NEAR AI's price for that model) plus a markup, with a ref that works once, so a retry never charges twice. Each charge is capped at $2, each account at its daily cap ($20 by default, set by the owner), and unused credits can be withdrawn at any time, even while the contract is paused. See [`sc/src/Credits.sol`](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/sc/src/Credits.sol) and a [live charge on Celo Sepolia](https://sepolia.celoscan.io/tx/0x0abb9778f2d21a75a5cec6d714b363eca2892810142ec7b96854278aaabd142c).

### Is a refused payment on chain?
A payment HelloFugu refuses before sending (no approval, over the most the owner agreed to pay for an x402 request, a contract the session does not allow) has no transaction. HelloFugu never shows a transaction link for one.

## Other

### How do I report a security issue?
Open an issue on [GitHub](https://github.com/hellofugu-ai/hellofugu-celo/issues/new). Please do not include keys, personal data or a working exploit in a public issue; describe the problem and we will follow up.

### Where can I see whether HelloFugu is up?
On [status.hellofugu.xyz](https://status.hellofugu.xyz), checked every 5 minutes. See [Status](https://docs.hellofugu.xyz/status).
