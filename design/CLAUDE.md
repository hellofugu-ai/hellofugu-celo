# CLAUDE.md — design/

Source of truth for HelloFugu's visual design: design tokens, app screens, Mind characters, and reference images. Owner: Nabil. Issue: #10. Consumed by `apps/fe` (Ancung) and `apps/landing` (Nabil).

**Update this file in the same PR whenever you add a design file, rename a token, or change a rule below.** Root rules in `/CLAUDE.md` also apply.

## Files

| Path | What |
|---|---|
| `hellofugu.pen` | Main design file (pen.dev / Pencil). Frames: `0 · Start here` (how to read the file), Design Reference, Font Reference, Design Tokens · Light/Dark, `HelloFugu · Atomic Components`, `HelloFugu · States & Interactions`, `HelloFugu · Product map`, sections `3 · Start` to `8 · Attack Playground`, and `Archive · v0.1 screens` |
| `brands/` | Logos of the services HelloFugu runs on, from each company's own brand kit or site, with sources and usage notes in `brands/README.md`. Used by the landing's "Powered by" strip (#99) |
| `generated-*.png` | Images made in pen.dev (Google generative AI; JPEG data despite the `.png` name) and referenced by frames in `hellofugu.pen`: `-10` to `-14` are the earlier characters, `-1` to `-9` and `-15` to `-18` the Fugu work (see Mind characters) |
| `hellofugu-assets/` | Reference images (third-party, from Pinterest) used by the Design Reference and Font Reference frames. **Gitignored and kept on Nabil's machine only**, so those two frames look empty for everyone else. Never commit or ship them |

Open `.pen` files in pen.dev or through the Pencil MCP tools. `hellofugu.pen` is plain JSON on disk, but edit it only through pen.dev / Pencil so ids and layout stay valid. pen.dev keeps edits in memory until you press Ctrl+S; check `git diff` before committing.

## Design tokens (v0.3, "Reef", 4 Dec 2026)

Tokens live as variables in `hellofugu.pen`, with a `mode` theme (`light`, `dark`). Code in `apps/fe` and `apps/landing` should use the same token names. v0.3 replaced the "Stone & Lime" palette (warm stone and a lime accent, kept in git history) with an ocean theme picked by Nabil from three options drawn in the file (`Palette options v1` and `v2`): sea-foam neutrals, a deep reef blue for main actions, and aqua as the one accent, so the orange Fugu characters stand out.

| Token | Light | Dark |
|---|---|---|
| `bg` / `surface` / `surface-muted` / `surface-hover` | `#EFF5F4` / `#FFFFFF` / `#DEE9E7` / `#F6FAF9` | `#071A22` / `#0E2530` / `#15303B` / `#122A35` |
| `border` / `border-strong` | `#D3E0DE` / `#B9CCCA` | `#1B3844` / `#29495A` |
| `text-primary` / `text-secondary` / `text-tertiary` | `#0C2530` / `#4A6470` / `#4F6874` | `#E8F3F4` / `#9DB5BD` / `#86A1AB` |
| `primary` / `on-primary` / `primary-hover` | `#0C2530` / `#FFFFFF` / `#1B3A48` | `#E8F3F4` / `#0C2530` / `#C9DEE2` |
| `accent` (aqua) / `on-accent` | `#3DD6C4` / `#062A26` | same |
| `accent-soft` / `accent-strong` / `accent-hover` / `focus` | `#D3F5F0` / `#0B6B68` / `#2EC4B2` / `#0B6B68` | `#0D3A3A` / `#5FE3D3` / `#6BE3D5` / `#3DD6C4` |
| `success` / `success-soft` | `#256B2A` / `#E1F1E3` | `#5CC97A` / `#0F2A1C` |
| `warning` / `warning-soft` | `#8C5A00` / `#FBF0DA` | `#F0B43C` / `#2B2210` |
| `danger` / `danger-soft` / `danger-fill` / `danger-hover` / `on-danger` | `#B42F1E` / `#FBE6E2` / `#B42F1E` / `#9A2617` / `#FFFFFF` | `#FF6A55` / `#33161A` / `#C93A26` / `#B53322` / `#FFFFFF` |
| `info` / `info-soft` | `#245CB8` / `#E2ECFA` | `#7AA7FF` / `#11233D` |
| `toast-bg` / `toast-fg` | `#0C2530` / `#FFFFFF` | `#15303B` / `#E8F3F4` |
| `scrim` / `scrim-soft` / `shadow` | `#0C253066` / `#0C253040` / `#0C253012` | `#000000B3` / `#00000080` / `#00000066` |
| `node-mind` | `#0C2530` | `#E8F3F4` |
| `node-skill` / `node-tool` / `node-app` / `node-wallet` / `node-memory` / `node-model` | `#3DD6C4` / `#4C7DF0` / `#9B6CF0` / `#FF8A3D` (Fugu orange) / `#E7739B` (coral) / `#8FA3AA` | same |

- Contrast (v0.3, checked with a script on 4 Dec 2026): every text token on `bg`, `surface`, `surface-muted` and its own `-soft` background, `on-primary` on `primary`, `on-accent` on `accent`, `on-danger` on `danger-fill` and `toast-fg` on `toast-bg` pass WCAG AA (4.5:1) in both modes; `focus` is 5.7:1 (light) and 9.8:1 (dark) on `bg`. Bright aqua is not a text colour on light backgrounds (about 1.6:1): use `accent-strong` for aqua text and icons.
- `success` is leaf green and `warning` amber so neither reads as the aqua accent.
- Interaction colors: `primary-hover`, `accent-hover`, `danger-hover`, `surface-hover`, `focus` (keyboard focus ring), `toast-bg`, `toast-fg`, `scrim`, `scrim-soft` (backdrops behind dialogs and sheets), `danger-fill` (solid red buttons; `on-danger` stays white in both modes).
- Mind Graph node colors: `node-mind`, `node-skill`, `node-tool`, `node-app`, `node-wallet`, `node-memory`, `node-model`; denied/error edges use `danger`.
- Type: `font-heading` (Geist, placeholder until a heading font is chosen), `font-body` (Geist), `font-mono` (Geist Mono). Sizes `size-display` 64, `size-h1` 48, `size-h2` 36, `size-h3` 24, `size-title` 18, `size-body` 16, `size-small` 14, `size-caption` 12.
- Spacing: `space-1` 4 … `space-24` 96 (4-pt scale).
- Radius: `radius-sm` 8, `radius-md` 12, `radius-lg` 16, `radius-xl` 24, `radius-full` 999 (buttons, badges).

## Rules

- Visual direction: minimal and modern (Apple-like), with an ocean theme (Reef, v0.3). The warmth comes from the orange Fugu characters, not from many UI colors.
- **No gradients on UI elements** (buttons, cards, badges, inputs, chips). Gradients are fine inside photos and background imagery.
- One accent color (aqua), used sparingly. Primary actions are solid deep reef blue (light mode) / off-white (dark mode).
- **Mono font only for wallet addresses.** Nowhere else, not for amounts, ids or hashes.
- Every screen must work in light and dark mode.
- Mind characters: do not copy existing characters or another product's "collector toy box" look.
- Copy follows `apps/landing/CLAUDE.md` (never "rejected on-chain"; "private" only for Confidential TEE models).

## Components and states (v0.2)

- `HelloFugu · Atomic Components` holds every reusable component, named `Group/Variant` (`Button/Primary`, `Badge/Warning`, `Meter/Frozen`, `Nav/Active`, ...), in three sections: atoms, molecules, organisms. Screens should use instances of these, not hand-built copies.
- `HelloFugu · States & Interactions` shows each component in every state (default, hover, pressed, focus, disabled, loading, error and the money lifecycle: waiting, approved, declined, expired), the motion rules, and a dark-mode check.
- Motion: see "Motion (v0.3)" below.
- The sidebar has no testnet notice (team call, 6 Nov); testnet is stated on sign-in and in try-out.
- Recent chats (#54) show in the desktop and tablet sidebar too, under the menu, with a New chat button; the open chat is highlighted only on chat screens. The folded rail has no chat list.
- Theme lives in the account menu (N1.8), opened from the account row at the bottom of the sidebar, the rail avatar, or the phone drawer's gear: Appearance System (default, follows the device), Light or Dark, then Sign out. It applies to the whole app, not per Mind.
- Sidebar opens and folds: desktop starts open (256) with a fold button that turns it into the icon rail (72) and widens the content, and remembers the choice; tablet starts as the rail, whose top button opens the full sidebar over the content with the page dimmed (N1.5, N1.6).
- Navigation by size: sidebar (256) on desktop 1440, icon rail (72) on tablet 834, and on phone 390 a top bar (menu, Mind switcher, Approvals with a count) plus a left drawer with every place and Recent chats (picked over a bottom bar on 6 Nov; Recent chats needs #54). Approvals always show their count: sidebar, rail and phone top bar. Screens are designed at those three widths and checked at 320.
- Money rules (Celo, 29 Nov 2026): every payment asks the owner in the app, unless the owner set a payment rule (a max amount to addresses they listed). Each Mind acts from its owner's Altana wallet through a session with per-stablecoin daily caps, a contract allowlist and an expiry, enforced on chain: a payment over a cap is blocked even if approved, and nothing leaves the wallet. Revoking the session (one passkey transaction on Wallet) replaces Freeze. The wallet stays the owner's, so deleting a Mind never strands funds. Replies are paid from prepaid credits (pay as you go).
- Page titles are the `Page Title/Large` (32/15, desktop and tablet) and `Page Title/Small` (26/14, phone) components; the actions beside them (buttons, search, balance) stay free per screen. All 178 page headers in sections 3 to 8 use them. The Gmail logo is `Logo/Gmail`. Loading uses `Skeleton/Skill Card` and `Skeleton/Job`.
- Not components on purpose: phone sheets (only the shell and the `Grabber` are shared; each sheet's content is its own, and pen.dev components have no slot for free content) and the one-off Wallet loading layout (W1.5).
- No shield, zap, sparkles or rocket icons; the verification badge uses `badge-check`.
- Verification badge wording follows `docs/api-contract.md` §4: a normal chat reply is "Verified via NEAR AI TEE gateway" (`gateway_tee`, the `Badge/Verified` default); "Verified private (model TEE)" only when every step ran in the model TEE; anything else, incognito models included, gets no badge. In the model picker, TEE models are marked "Private (model TEE)".
- `node-mind` flips to near-white in dark mode, so icons on it use `on-primary` there (aqua on near-white is unreadable).
- The live view map sits in a centered 360 x 240 `Graph` frame, so it stays centered in any panel width.

## Motion (v0.3, 6 Nov)

Based on Emil Kowalski's rules (`emil-design-eng` skill): the more often people see something, the less it moves; delight only for rare moments. Animate `transform` and `opacity` only.

**Tokens**
- `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` for anything entering or responding. `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)` for things moving on screen. `--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1)` for drawers and sheets. Hover and color changes use `ease`. Never `ease-in`.
- Durations: press 100 to 160 ms; tooltips and menus 150 ms; enter 200 ms, leave 150 ms; drawers and sheets 300 ms. UI motion stays under 300 ms; only the rare moments below run longer.

**Rules**
- Press: scale 0.97 to 0.98 on anything tappable, release faster than press.
- Hover only for real pointers (`hover: hover` and `pointer: fine`).
- Focus ring 2 px `focus`, 2 px outside, keyboard only.
- Enter: fade + 8 px rise. Never from `scale(0)`; start at 0.95 or more with opacity 0.
- Menus and popovers (Mind switcher, account menu) scale 0.96 to 1 from their trigger. Dialogs scale from the center.
- State swaps on a button (Approve, Sending, Sent): 200 ms crossfade with a 2 px blur.
- No animation for keyboard actions (Enter to send, Esc, shortcuts) or for switching menu items and tabs, except the active tab highlight sliding (clip-path).
- Money amounts never count up or tick; a new balance crossfades. No bounce and no shake on anything about money.
- Drawers, sheets and toasts can be swiped away; a quick flick (velocity over 0.11) dismisses, no distance threshold. Dragging past an edge slows down instead of stopping.
- Reduced motion: keep fades and color changes, drop movement, scale and per-word fades.

**Chat streaming** (events in `docs/api-contract.md` §3)
- `run.started`: Penny's bubble appears with a thinking dot; Send turns into Stop.
- `reasoning.delta` is not shown in the chat (at most a small "Thinking" label).
- `tool.called`: the tool pill fades in (150 ms) and its live view line lights.
- `tool.approval_required`: the approval card enters (200 ms) and the Approvals badge pops once (0.9 to 1).
- `text.delta`: smoothed streaming. Chunks are buffered and revealed at a steady pace; each new word fades in over about 150 ms. No fake blinking cursor.
- `run.verified`: the verification badge fades in under the bubble.
- Old threads load instantly, no animation. The view follows new text unless the user scrolled up; then a "New message" button appears.

**Moments**

| Moment | How often | Motion |
|---|---|---|
| Live view line lights | Each tool call | Line draws from the Mind to the node (300 ms), the node pulses once |
| Approve a payment | Several times a day | Press, label crossfade to Sending then Sent, the card shrinks to one line (250 ms) |
| Skeleton to content | Sometimes | Slow linear shimmer, crossfade to content |
| Freeze | Rare | Balance card fades to grey and the snowflake pops in with a small spring (400 ms) |
| Penny is ready (L3.5) | Once per Mind | Character enters with a spring (bounce 0.2), limit lines stagger in 50 ms apart |
| Attack blocked (X1) | Rare, the demo moment | Wallet line turns red, the lock clicks once, the proof items stagger in (about 500 ms total) |
| Builder drag | While building | Block follows the pointer on a spring, + spots fade in (120 ms), the block settles with a small bounce |

## Mind characters (#13, v0.4)

**Being replaced (4 Dec 2026, #3): Fugu, an orange pufferfish.** The characters below came over from the earlier codebase and are not original to HelloFugu, so they are being redrawn. Work so far, in `hellofugu.pen`:

- `Fugu Characters v1 (concept)` (`generated-1` to `-4`): a standing pufferfish with arms and legs, plus three outfits. Dropped: no limbs wanted.
- `Fugu Character v2 (main, no limbs)` (`generated-5` to `-7`): fins only, big round eyes, three views.
- `Fugu Character v3 (deadpan, toy style)`: v3 (`generated-8`, half-lidded eyes, two buck teeth), v4 (`generated-9`, open eyes, many teeth) and **v5 (`generated-15`), the chosen main character**: a round orange pufferfish sitting on the ground, no arms or legs (pectoral fins as hands, a fan tail fin, a small dorsal fin), smooth matte finish like a 3D-printed toy, a puffy cream lower lip and belly like a wide muzzle, a row of small crooked white teeth sticking out over it, short blunt spike nubs over the back, big friendly eyes with large dark brown pupils and sparkle highlights, no blush.
- `Fugu Minds v1 (outfits on v5)` (`generated-16` General Assistant, `-18` Payments Mind, `-17` Email Manager): role props (headset, planner and coffee; visor, puffer vest, coin pouch, padlock pin and calculator; postal cap, messenger bag, sealed envelope and magnifying glass). Not final: pen.dev's generator takes text only, so the face drifts and small legs appeared. Nabil redoes them in an image-to-image generator (Gemini) with v5 as the reference image.

Mood references (a 3D crocodile figure, a designer-toy bird, a 3D-printed anglerfish, a chunky purple creature) are in `hellofugu-assets/char-ref/fugu/` (gitignored), for mood only. The final art keeps the file names below (`characters/minds/<template-id>.webp` and `-hover.webp`).

Earlier art (still shipped until the Fugu art replaces it):

Frame `Mind Characters v0.3` in `hellofugu.pen` (earlier tries were removed). One shared base character for every Mind; the outfit color and one prop change with its job.

- Same for all: big puffy cloud-shaped head on a small body with short limbs, matte vinyl finish, **charcoal** base color (cream was the alternative), flat half-moon eyes with a heavy lid and pupils glancing sideways (deadpan but cute), a small rounded **lime beak**, pink blush, and a lime sprout on top (the HelloFugu mark).
- Per Mind (v0.4, 8 Nov, richer outfits): General Assistant = lime blazer, white shirt, bow tie, round gold glasses, satchel, planner with sticky tabs, thumbs up; Payments Mind = lime visor cap, mustard quilted puffer vest over a cream turtleneck, gold bracelet, coin pouch, a fan of plain notes and a calculator, arms crossed; Email Manager = orange mail carrier uniform and cap with a lime feather, messenger bag full of envelopes, rubber stamp, holding up a sealed envelope. Props carry no text, numbers, logos or currency symbols.
- Each Mind has two poses: the deadpan rest pose and a lively "hover" pose (happy arc eyes, open beak), used by the landing cards (rest pose by default, the second on hover).
- Inspired by big-head designer toys, but drawn our own way. Never copy a specific existing character: references are for mood only.
- Avoid: collector-toy packaging, fur or busy textures, logos, text or currency symbols on props, gradients behind characters in the app UI.
- 3D (Three.js) is only considered for the landing page hero; in the app, characters are images and their use is up to `apps/fe`.
- Current art (v0.4): `characters/minds/<template-id>.webp` and `<template-id>-hover.webp`, transparent, file names match the template ids (`general-assistant`, `payments-mind`, `email-manager`). The app's `apps/fe/public/minds/<template-id>.jpg` are made from the rest poses (1408 x 768, the old warm grey background). The v0.3 images (`generated-10.png` base, `-11` Payments, `-12` General Assistant, `-13` Email Manager, `-14` cream base) stay as references; their numbering does not follow the templates, which is how the app got two of them swapped (#79).
- Character references live in `hellofugu-assets/char-ref/` (gitignored).
- Prompts used for v0.3 and v0.4 (and tips to stay on-model in other generators): `characters/prompts.md`. pen.dev images are made by Google generative AI (C2PA label, SynthID watermark); the files are JPEG despite the `.png` name.

## Copywriting (UX first, draft; Ancung may extend)

- Write for the user, not the engineer. No technical words in the UI: say "Blocked" not `limit_exceeded`, "your limits are enforced by your wallet, out of your Mind's reach" not "session key permissions", "sign in with your wallet" not "SIWE".
- **No em dashes (—).** Use a period, a comma, or a colon instead.
- Be transparent: when something is blocked, waiting, or costs money, say what happened, why, and what the user can do next.
- Short sentences, plain verbs, sentence case for buttons ("Connect wallet", "Allow").
- Amounts always show the token (`2.50 USDT`). Wallet addresses use the mono font.
- Testnet is stated plainly: "Running on Celo Sepolia. No real money."
- Never mention the hackathon or call the product a "demo" in the UI. The shared try-out wallet's addresses are "test addresses".

## Screens (v0.2)

Screens live in sections `3 · Start` to `8 · Attack Playground`, one board per screen code from the Product map (L1 to L3, T1 try-out, C1, C2, N1 navigation, M1 Mind settings, E1 app states (signed out, offline, not found), W1 to W5, A1, S1 to S3, K1, K2, P1, B1, X1). Also W1.6 (a Mind with no wallet yet), W5.5 (a failed payment) and C1.7 (Email helper: summary and a Gmail draft, never sent by the Mind). Removed by #55: W1.3 (near the daily limit), A1.5 (expired approval), S2.3 (waiting for Meteor), S3.2 and S3.3 (skill wallet limits and taking money back). Each row of a board is one state with a code (`W1.2`), a name and a note; frames are drawn at desktop 1440, tablet 834 and phone 390 ("full page" phone frames show the whole scroll). Every main screen has its empty, loading, error and blocked states.

- Content follows what the backend and engine really do (`docs/api-contract.md`): the five real skills, Gmail as the only app, keys with allowed sites, Autopilot that can't move money or use keys, Attack Playground stops from the per payment limit, the address list and freeze (#16), plus a fake bill that Penny flags instead of paying (X1.7), after the approval layer (X1.3 to X1.6), no transaction link for a stop.
- Try-out (T1, #43): "Try without a wallet" sits under the wallets on sign-in and skips Set limits. An aqua banner shows messages left (20) and the shared test wallet's limit (0.05 NEAR per payment, approved addresses). Owner actions (freeze, limits, keys, Autopilot, own wallet) open "Connect a wallet to do this"; after 20 messages the chat ends with Connect Meteor.
- Mind wallets are the owner's Altana smart wallets (0x addresses, shown shortened like `0x1234…abcd`).
- Builder is a full-screen mode, like a design tool: no sidebar or rail, only a top bar with a back arrow (no label, since people may arrive from a link; it always goes to Autopilot), approvals with their count, Test run and Save. It opens only from Autopilot (Edit steps, New job); there is no Builder menu item (decided 6 Nov). Adding a block: drag from the block list on desktop, and on every size a + marks each spot the engine accepts (between steps, before the If, an empty Yes or No ending; never before Start or after an ending). On phones there is no dragging: tap a +, pick from a sheet that only lists blocks that fit there, and the new block's settings open (WCAG 2.2, 2.5.7). A tapped block opens its settings in a sheet. Phones have no schedule switch in Builder; turning a job on or off lives in Autopilot. The If block's endings are labeled Yes and No.
- Empty, no results and couldn't-load states fill the whole content area (full width and height, content centered) instead of a small box at the top. Phone frames for those states are one screen (844), not full page.
- Autopilot on tablet and phone is list first: tapping a job opens its own detail page (P1.6); desktop keeps list and detail side by side.
- The v0.1 screens (light and dark) moved to `Archive · v0.1 screens`; don't build from them.
- Dark mode: each section `3 · Start` to `8 · Attack Playground` is a component, and `<section> · Dark` beside it (400 px to the right, same y) is an instance of it with the `dark` theme. **Edit only the light section**; the dark one follows by itself. Never edit inside a dark mirror. When restacking sections, move each dark mirror with its section.
- Colors in screens come from tokens. The only fixed colors are the Gmail logo red and the white caption card on the sign-in photo (it sits on a photo, so it stays light). Dialog and sheet backdrops use `scrim` / `scrim-soft` (v0.2), which are darker in dark mode.
- L1.5 "What is a Mind?": opened from the link on sign-in; three points (talks with you, has its own wallet, can't go past your limits) and Got it. Dialog on desktop and tablet, bottom sheet on phone.
- Penny's voice (decided in #55): replies have character (warm, a little dry), but money facts stay plain: amount, recipient, that the owner approved, the tx link or the rule that stopped it. Real replies come from the model, shaped by `soul.identity` in `engine/templates/*.json` (Axel updates it). The L2 card lines will come from a `quote` field in `GET /v1/templates` (Axel adds it; until then the FE hardcodes them per template). Static UI text is ours.
- Attack Playground has two layers (#55). Layer 1: the injected request stops at the approval card, flagged Suspicious with Decline as the main button (X1.3); declining ends it (X1.4). Layer 2: if the owner presses Approve anyway, the wallet session's on-chain cap refuses it: nothing leaves the wallet, no tx link (X1.5, X1.6). The playground never approves on the owner's behalf. A fake bill Penny flags itself never reaches an approval card (X1.7).
- The example Mind in every screen is "Penny" (Payments Mind); it is sample content, not a product name.


Note (29 Nov 2026): the screens in `hellofugu.pen` were drawn for the earlier wallet flow (limits dialogs, freeze, Meteor); the shipped app follows `apps/fe/CLAUDE.md` where they differ. The logo wordmark now reads HelloFugu (`logo/README.md`).
