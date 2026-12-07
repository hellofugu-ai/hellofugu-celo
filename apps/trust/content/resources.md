---
title: Resources
description: Documents and commands to check HelloFugu's claims yourself, grouped by verification, contracts, API and security.
---

## Verification

- [An owner's credit top-up on Celo mainnet](https://celoscan.io/tx/0x4e03b1cb148ec8934994f10c412acc06ff348974d1489beb80269afb57b16193): 0.1 USDC into the Credits contract on 7 Dec 2026, tagged with the ERC-8021 attribution code `celo_3c136e002892`.
- [A credit top-up sent by a Mind on Celo mainnet](https://celoscan.io/tx/0x1398f84d47d0cf51ab8b0345c9ce4295133d1f54f201df8014e26297bc540a6e), through the [session the owner granted](https://celoscan.io/tx/0x17a57f4f5832e1a6b47b788d3dabe4b789a6a7b4e6293bd8c411985abe7e3c9a) from their Altana wallet, and a 0.01 USDC [x402 payment](https://celoscan.io/tx/0xb22680e054bd6e2d0a007c4e33f3197f0f7c53882b08d23251c13d640cc0ab23) to a Self-verified service.
- [A live pay-as-you-go charge on Celo Sepolia](https://sepolia.celoscan.io/tx/0x0abb9778f2d21a75a5cec6d714b363eca2892810142ec7b96854278aaabd142c): on 29 Nov 2026 a reply from `z-ai/glm-5.3-flash` (6768 input and 44 output tokens, $0.00056344 at NEAR AI's price) was charged $0.00062 (620 micro-USD) by the biller key on the Credits contract, tagged with the ERC-8021 attribution code `celo_3c136e002892`.
- [A verified reply's TEE Explorer report](https://proof.t16z.com/reports/1b374e5b10031496c6c45bc7749038d7e7cd26a16996455f893b6b5dd44a9db2): reads VERIFIED.
- [Verified replies](https://docs.hellofugu.xyz/verified-replies): badge levels and what the proof holds.
- [How a reply is priced](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/apps/be/src/credits.ts): tokens times NEAR AI's live price per model, plus the markup, rounded up to the micro-USD; one ref per run segment, so a retry never charges twice.

## Contracts

- [Contracts README](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/sc/README.md): what MindRegistry and Credits do, how money moves through Credits, the deployed addresses and how to verify them.
- Celo mainnet: [Credits proxy on Celoscan](https://celoscan.io/address/0x0Da7dBe928a9eb7b4d2D3652949FFD495B9A9c49#code) and [its implementation](https://celoscan.io/address/0xE9aFfC39B9FDc19aDA63C7D85Ed549500dA3568E#code).
- Celo mainnet: [MindRegistry proxy on Celoscan](https://celoscan.io/address/0x76D244A28a99c835E36FAA578d2a07722E357D41#code) and [its implementation](https://celoscan.io/address/0xbe4dd1f7B26CD1c42cCE5D19E66250b662Aa5d29#code).
- Celo Sepolia (testnet, 29 Nov 2026): [Credits proxy on Celoscan](https://sepolia.celoscan.io/address/0xf93eDd26E4F8065F3B1D99785b1DFcc82faa0810#code) and [its implementation](https://sepolia.celoscan.io/address/0x9E2dbB4930607e58401c3F55cBE2e0819A8A0523#code).
- Celo Sepolia: [MindRegistry proxy on Celoscan](https://sepolia.celoscan.io/address/0x56979C925faA2b84637f2991c31fD6B1b33624b0#code) and [its implementation](https://sepolia.celoscan.io/address/0x6CEaf0D037e628d8c08e1462f628BDE4dA633813#code).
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
