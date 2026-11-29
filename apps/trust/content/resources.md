---
title: Resources
description: Documents and commands to check HelloFugu's claims yourself, grouped by verification, contracts, API and security.
---

## Verification

- [Receipts: check them yourself](https://github.com/hellofugu-ai/hellofugu-celo#receipts-check-them-yourself): every on-chain claim with its transaction.
- [A verified reply's TEE Explorer report](https://proof.t16z.com/reports/1b374e5b10031496c6c45bc7749038d7e7cd26a16996455f893b6b5dd44a9db2): reads VERIFIED.
- [Verified replies](https://docs.hellofugu.xyz/verified-replies): badge levels and what the proof holds.
- [How the NEAR Intents quotes are checked](https://github.com/hellofugu-ai/hellofugu-celo#near-intents-quotes-signed-by-1click): 1Click's signature, checked with the official SDK.

## Contracts

- [Registry contract: verify it without a browser](https://docs.hellofugu.xyz/contracts#the-registry-contracts-source-is-verified): three RPC commands that print the code hash, the build info and SourceScan's record.
- [Registry contract interface](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/sc/README.md): methods, events and upgrade rules.
- [Swarm auction rules](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/sc/swarm/RULES.md): the round, the bond and who can close.
- [Swarm auction safety choices](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/sc/swarm/README.md): the 9 findings of the 13 Nov review and how each was fixed.
- [Swarm simulation report](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/sc/swarm/simulation-report.md): 20 buyers, 5 sellers, money conserved every round.

## API

- [OpenAPI spec](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/docs/openapi.json), rendered in the [API reference](https://docs.hellofugu.xyz/api-reference).
- [API contract](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/docs/api-contract.md): every route, field and event.
- [Streaming events](https://docs.hellofugu.xyz/events) and [Errors](https://docs.hellofugu.xyz/errors).
- [Status page](https://status.hellofugu.xyz) and its data at [GET /v1/status](https://api.hellofugu.xyz/v1/status).

## Security

- [Security model](https://github.com/hellofugu-ai/hellofugu-celo#security-model): the layers and how to see each one stop an attack.
- [What is private, and what HelloFugu keeps](https://docs.hellofugu.xyz/privacy).
- [Hosted demo setup](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/deploy/README.md): firewall, tunnel, where keys live.
- [Report an issue](https://github.com/hellofugu-ai/hellofugu-celo/issues/new).
