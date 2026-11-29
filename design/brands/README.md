# Brand logos for the "Powered by" strip (#99)

Official logo files for the landing page "Powered by" strip (light warm-grey background `#F3F2EE`). Each file comes from the company's own brand kit where one exists; otherwise from the company's own website or official GitHub repo. Files are used as given unless a note says otherwise. Collected 2026-11-10.

Aspect ratio = width / height of the file's viewBox (SVG) or pixel size (PNG).

| File | Company | Variant | Aspect | Brand kit / source page | Direct file URL | Notes |
|---|---|---|---|---|---|---|
| `near-ai.svg` | NEAR AI | Primary wordmark "NEAR AI", colour (ink + blue, for light backgrounds) | 5.28 | https://near.ai/brand (Brand guidelines v2.0) | https://near.ai/branding/logos/primary/primary-color.svg | Kit: "Use the color marks for hero and marketing; monochrome for dense UI." Clear space 22% of logo height on all sides; min width 120 px. Full kit: https://near.ai/assets/imported/719be5c6e0d034a39905.zip |
| `near-ai-black.svg` | NEAR AI | Primary wordmark, black (ink, for light backgrounds) | 5.28 | https://near.ai/brand | https://near.ai/branding/logos/primary/primary-black.svg | Same rules as above. |
| `zai.svg` | Z.ai (Zhipu) | Icon only (Z tile, dark grey) | 1.00 | No public Z.ai brand kit found (z.ai/brand 404). Logo used by z.ai itself (site and chat header). | https://z-cdn.chatglm.cn/z-ai/static/logo.svg | No official "Z.ai" wordmark/lockup found on z.ai, docs.z.ai (Mintlify logo is the same Z tile: https://mintcdn.com/zhipu-32152247/B_E8wI-eiNa1QlPV/logo/light.svg) or the zai-org GitHub repos (`resources/logo.svg` is the same 30x30 icon). Pair it with a "Z.ai" text label if needed. |
| `qwen.svg` | Qwen (Alibaba) | Lockup (mark + "Qwen"), colour (blue mark, black text) | 3.73 | No public Qwen brand kit found. Official QwenLM GitHub. Same lockup as the qwen.ai header (which only serves a 180x48 PNG: https://img.alicdn.com/imgextra/i3/O1CN01JLF4IJ1yAv1ZE7bfQ_!!6000000006539-2-tps-180-48.png). | https://raw.githubusercontent.com/QwenLM/Qwen-MM-Plugins/HEAD/src/capabilities/video-edit/skill/assets/images/qwen-logo-en.svg (repo: https://github.com/QwenLM/Qwen-MM-Plugins) | Fallback: official GitHub asset, not a kit file. No usage guidelines found. |
| `composio.svg` | Composio | Logo (mark + "Composio"), black, for light backgrounds | 5.19 | https://brand.composio.dev/logo | https://brand.composio.dev/logos/Logo-Black.svg | Kit: "Use the white logo on DEV (dark) surfaces and the black logo on FOR YOU (light) surfaces." Clear space: x on all sides, where x is the logomark width. |
| `mastra.svg` | Mastra | Lockup (mark + "mastra"), black | 4.09 | No public Mastra brand kit found (mastra.ai/brand, /press, /media-kit 404). Taken from the mastra.ai site header. | Inline SVGs on https://mastra.ai/ (header `/` link): text layer `viewBox="0 0 131 32"` (`data-wordmark-layer="text"`) and the static mark frame `viewBox="0 0 1000 610"` (`logo-lottie-frame0`) | Fallback: site assets. On mastra.ai the header lockup is two layered SVGs (the mark is animated); this file puts the static mark frame and the text layer together in one SVG at the exact positions the header renders them (checked against a screenshot), with `currentColor` set to `#000000`. Mark-only official file: https://raw.githubusercontent.com/mastra-ai/mastra/main/docs/static/img/integrations/mastra.svg |
| `agentmail.svg` | AgentMail | Landscape logo (mark + "AgentMail"), light-mode (`#18181B`) | 4.96 | No brand kit page (agentmail.to/press is media coverage only). Official docs logo for light mode. | https://raw.githubusercontent.com/agentmail-to/agentmail-docs/HEAD/fern/assets/logos/agentmail-logo-landscape-light.svg (byte-identical to the logo served on https://docs.agentmail.to/) | Fallback: official docs/GitHub asset. No usage guidelines found. |
| *(missing)* `google.svg` | Google | not saved | n/a | https://about.google/brand-resource-center/brand-elements/ | Asset download is behind a confidentiality/usage agreement on the Partner Marketing Hub. | Not saved on purpose. Google's guidelines: "Don't use the Google logo in marketing materials for a business or to imply endorsement from Google", and the same for the Google G. A "Powered by" strip on our landing page is marketing material. Use plain text (e.g. "Gmail, Google Calendar") instead, unless the team decides otherwise. |

## Checks done

- Every SVG is a real SVG (not an HTML error page), has no `<script>`, event handlers or external references, and renders (checked on `#F3F2EE`).
- Files were downloaded into a scratch folder first; nothing from them was executed.

## Used on the landing page (`apps/landing/public/brands/powered/`)

- `near-ai.svg` (colour) and the other files as listed above.
- Google is not used: Google's brand rules don't allow its logo in marketing or to imply endorsement. Gmail and Calendar are named in plain text in the hero.


Removed 29 Nov 2026 with the Celo port (no longer used): NEAR, Meteor Wallet, OutLayer and NEAR AI Agent Market logos. Celo, Altana, Self, Textile, LI.FI and x402 logos live in `apps/landing/public/partners/` with their sources in `SOURCES.md` there.
