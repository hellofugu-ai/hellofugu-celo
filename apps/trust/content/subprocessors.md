---
title: Subprocessors
description: The third-party services HelloFugu uses, what each one does, and what data it receives.
---

Services outside HelloFugu that receive data when you use it. Each entry says what it is for and what it gets.

### NEAR AI Cloud
- **Function:** language model and embeddings
- **Runs in:** a TEE; each reply is verified against the attestation
- **Used for:** every chat reply, workflow step and memory search, and the per-model token prices that set what a reply costs. Prompts and replies are processed inside the TEE.

### Altana
- **Function:** the owner's smart agentic wallet and its relay
- **Runs in:** Altana's relay; the wallet itself is an account on Celo
- **Used for:** sending the Mind's payments, swaps, bridge sends and top-ups with the session key, within the session's on-chain caps; the relay pays gas and charges the wallet. Receives each transaction's calls, amounts and recipients.

### Celo RPC (Forno)
- **Function:** Celo network access
- **Runs in:** Celo's public RPC (`forno.celo.org` on Celo mainnet, `forno.celo-sepolia.celo-testnet.org` on testnet)
- **Used for:** sign-in signature checks for smart wallets, credit balances, top-ups, charges, payment checks and the status checks. Receives public addresses and transaction hashes.

### x402 facilitator (Celo)
- **Function:** settles pay-per-request payments
- **Runs in:** `api.x402.celo.org` on Celo mainnet, `api.x402.sepolia.celo.org` on testnet
- **Used for:** only when the owner approves an x402 purchase. Receives the signed payment (amount, token, payer and payee).

### buy agent marketplace
- **Function:** catalog of services other AI agents sell per request over x402
- **Runs in:** `gateway.usebuy.ai`
- **Used for:** the catalog, which the engine downloads and searches itself, so a search sends nothing about the owner. After the owner approves a purchase, the request the Mind wrote goes to that service's own URL from the catalog, with the x402 payment.

### Textile FX
- **Function:** quotes and swaps between USD₮ and local stablecoins
- **Runs in:** `api.textilecredit.com`
- **Used for:** quotes (amount and tokens) and, on Celo mainnet only, swaps after the owner approves, which also send the wallet address.

### LI.FI
- **Function:** routes to other chains
- **Runs in:** `li.quest`
- **Used for:** bridge quotes and, where the chain allows it, bridge sends after the owner approves. Receives the amount, tokens, chains and the sending and receiving addresses.

### Self
- **Function:** Self Agent ID, a passport-backed agent identity
- **Runs in:** Self's API and the Self app on the owner's phone
- **Used for:** only when the owner registers a Mind's Self Agent ID. Receives the owner's address and the new agent address; the passport proof happens in the Self app, and the backend asks only for age 18 or over and an OFAC check.

### Composio
- **Function:** app connections (OAuth)
- **Runs in:** Composio's hosted service
- **Used for:** Gmail, Google Calendar and Meet, Sheets, Drive, Docs, Notion, Slack, Discord, Outlook, HubSpot and Zoom. Stores and refreshes the OAuth tokens; the tools read and write the owner's app data through it.

### AgentMail
- **Function:** a Mind's own email inbox
- **Runs in:** AgentMail's hosted service
- **Used for:** only Minds with the `email-address` skill. Receives the emails that Mind sends and receives.

### Phala TEE Attestation Explorer
- **Function:** public report for a TEE quote
- **Runs in:** proof.t16z.com
- **Used for:** only when the owner clicks **Check it in TEE Explorer**. Receives the Intel quote, no conversation text; the report is public.

### Vercel
- **Function:** web hosting
- **Runs in:** Vercel
- **Used for:** status.hellofugu.xyz and this trust site.

### Cloudflare
- **Function:** DNS and tunnel
- **Runs in:** Cloudflare
- **Used for:** the public names `hellofugu.xyz`, `app.hellofugu.xyz` and `api.hellofugu.xyz`, through a Cloudflare Tunnel to the hosted demo.

### Telegram
- **Function:** chat bot (optional)
- **Runs in:** Telegram
- **Used for:** only Minds whose owner linked a bot. Receives the owner's messages to the bot, the Mind's replies and approval cards.
