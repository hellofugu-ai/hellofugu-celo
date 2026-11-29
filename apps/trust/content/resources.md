---
title: Resources
description: Documents and commands to check HelloFugu's claims yourself, grouped by verification, contracts, API and security.
---

## Verification

- [A live pay-as-you-go charge on Celo Sepolia](https://sepolia.celoscan.io/tx/0x0abb9778f2d21a75a5cec6d714b363eca2892810142ec7b96854278aaabd142c): on 29 Nov 2026 a reply from `z-ai/glm-5.3-flash` (6768 input and 44 output tokens, $0.00056344 at NEAR AI's price) was charged $0.00062 (620 micro-USD) by the biller key on the Credits contract, tagged with the ERC-8021 attribution code `celo_3c136e002892`.
- [A verified reply's TEE Explorer report](https://proof.t16z.com/reports/1b374e5b10031496c6c45bc7749038d7e7cd26a16996455f893b6b5dd44a9db2): reads VERIFIED.
- [Verified replies](https://docs.hellofugu.xyz/verified-replies): badge levels and what the proof holds.
- [How a reply is priced](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/apps/be/src/credits.ts): tokens times NEAR AI's live price per model, plus the markup, rounded up to the micro-USD; one ref per run segment, so a retry never charges twice.

## Contracts

- [Contracts README](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/sc/README.md): what MindRegistry and Credits do, how money moves through Credits, the deployed addresses and how to verify them.
- [Credits proxy on Celoscan](https://sepolia.celoscan.io/address/0xf93eDd26E4F8065F3B1D99785b1DFcc82faa0810#code) and [its implementation](https://sepolia.celoscan.io/address/0x9E2dbB4930607e58401c3F55cBE2e0819A8A0523#code).
- [MindRegistry proxy on Celoscan](https://sepolia.celoscan.io/address/0x56979C925faA2b84637f2991c31fD6B1b33624b0#code) and [its implementation](https://sepolia.celoscan.io/address/0x6CEaf0D037e628d8c08e1462f628BDE4dA633813#code).
- [Credits tests](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/sc/test/Credits.t.sol): unit and fuzz tests, including withdrawals while paused and a fuzz test that reserves always cover what the contract owes.
- [Chain config](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/chains/chains.json): every address HelloFugu uses per network (stablecoins, Altana, ERC-8004, Self, x402, Textile, LI.FI).

## API

- [OpenAPI spec](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/docs/openapi.json), rendered in the [API reference](https://docs.hellofugu.xyz/api-reference).
- [API contract](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/docs/api-contract.md): every route, field and event.
- [Streaming events](https://docs.hellofugu.xyz/events) and [Errors](https://docs.hellofugu.xyz/errors).
- [Status page](https://status.hellofugu.xyz) and its data at [GET /v1/status](https://api.hellofugu.xyz/v1/status).

## Security

- [Security](https://docs.hellofugu.xyz/security): the layers and how to see each one stop an attack.
- [What is private, and what HelloFugu keeps](https://docs.hellofugu.xyz/privacy).
- [Hosted demo setup](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/deploy/README.md): firewall, tunnel, where keys live.
- [Report an issue](https://github.com/hellofugu-ai/hellofugu-celo/issues/new).
