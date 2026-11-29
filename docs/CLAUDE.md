# CLAUDE.md — docs/

Shared technical docs. `api-contract.md` (backend ↔ engine contract, events, Mind Graph mapping, DB schema, in §7 the backend API the browser calls, and in §8 the contracts on Celo) is defined in #7. `openapi.json` is the OpenAPI 3.1 spec of the same backend API (public routes, plus the engine's internal wallet routes tagged `Internal (engine)`); the docs site's Endpoints tab renders it from `main`. Owners: James + Axel.

HelloFugu runs on Celo (Celo Sepolia; mainnet not deployed): Sign-In with Ethereum, the Mind acting from its owner's Altana wallet through a session key, pay-as-you-go credits on the `Credits` contract, ERC-8004 and Self Agent ID per Mind. "NEAR AI Cloud" names only the AI model provider and its TEE verification. Both files were moved from the NEAR version on 29 Nov; routes are documented as `apps/be/src/server.ts` serves them.

**Update this file when you add a doc or change what a doc is the source of truth for.** When an API, event, or schema changes, update `api-contract.md` in the same PR as the code, and update the `CLAUDE.md` of every folder that consumes it. Root rules in `/CLAUDE.md` also apply.

- English only.
- Every claim about an external service cites the source (URL or skill path) and the date it was checked.
