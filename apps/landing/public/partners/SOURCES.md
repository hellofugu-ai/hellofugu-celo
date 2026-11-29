# Partner logos for the "Built on" strip

Official logo files only: the brand's own website, brand kit, or official GitHub org. No third-party logo sites. Every file is byte-for-byte the official file (nothing redrawn, recoloured, or edited). Collected 29 Nov 2026.

Aspect = width / height of the SVG viewBox (or width/height attributes when there is no viewBox).

| File | Brand | What it is | Aspect | Source page | Direct file URL | Date | Brand-use note |
|---|---|---|---|---|---|---|---|
| `celo.svg` | Celo | Wordmark "CELO", Onyx (paths have no fill set, so they render black). For light backgrounds. viewBox `0 0 968 219` | 4.42 | https://celo.org/brand-kit (Wordmark → Download) | https://drive.google.com/uc?export=download&id=1pivZ33_UOzHIw4-2RsjJ7dLSaTIy87SO (`RGB/Onyx/Celo_Wordmark_RGB_Onyx.svg` in the kit's Drive folder https://drive.google.com/drive/folders/1B6VSHjK6BTNH2ryNjKMJeePJshMIb0Df) | 29 Nov 2026 | Kit: Celo Foundation owns all brand assets; do not modify them in any way (design, colour, added words or elements); do not distort, rotate, outline, add effects or flip letters. Approved pairings include Onyx on Gypsum, Sand or Snow. Clear space: 1/2 x, where x is half the symbol height. Minimum width 100 px on screen. Other colours in the same folder: Gypsum, Snow (for dark backgrounds), Prosperity Yellow. |
| `altana.svg` | Altana | Lockup (3-colour mark `#3665E4` `#F2CB45` `#E2622E` + black "Altana" wordmark). For light backgrounds. viewBox `0 0 1680 441` | 3.81 | https://www.altana.network/ (site header, light theme) | https://www.altana.network/logo-dark.svg | 29 Nov 2026 | No brand kit or guidelines found (`/brand`, `/brand-kit`, `/press`, `/media-kit` all 404). Site header asset. A white-text version for dark backgrounds is at https://www.altana.network/logo-white.svg; mark only at https://www.altana.network/icon.svg. |
| `self.svg` | Self (Self Protocol) | Lockup (black mark with `#00FFB6` dot + black "Self" wordmark). For light backgrounds. **No viewBox**: `width="192" height="72"` | 2.67 | https://self.xyz/ (site header logo, `alt="Logo"`) | https://framerusercontent.com/images/hMVasQC3L0NyW9mvZutpuLYY1Xk.svg (the asset self.xyz's Framer site serves) | 29 Nov 2026 | No brand kit or guidelines found (self.xyz `/brand`, `/brand-kit`, `/press`, `/media-kit`, `/media` all 404; nothing on docs.self.xyz; selfxyz GitHub repos only hold app icons and the mark alone, e.g. `sdk/qrcode/assets/self-logo.svg`, white). Because the file has no viewBox, size it with its own 192x72 ratio (e.g. `height` + `width:auto` on an `<img>` with width/height set) and check it scales in the target browser. Uses an internal `clip-path="url(#a)"` only. |
| (`textile.svg`, not saved) | Textile FX (textilecredit.com, Celo stablecoin FX; not textile.io) | Lockup: colour mark (`#FF5CFF` `#F7CC1E` `#5272FF`, black outline) + "Textile" in `#1f2937`. For light backgrounds. viewBox `0 0 120 32` | 3.75 | https://docs.textilecredit.com/ (Textile FX docs host) | https://docs.textilecredit.com/textile-logo.svg | 29 Nov 2026 | **Caveat:** the word "Textile" in this file is live `<text>` (font Lato, fallback system sans), not outlined paths, so it renders in whatever font the viewer has and does not match the custom lettering in the app header. No brand kit found (textilecredit.com redirects to app.textilecredit.com, a SPA that serves its home page for `/brand`, `/press` etc.; no official GitHub org found). Consider using `textile-mark.svg` plus a text label instead. |
| `textile-mark.svg` | Textile FX | Mark only, colour (`#FF5CFF` `#F7CC1E` `#5272FF`, black outline). Works on light backgrounds. viewBox `0 0 192 192` | 1.00 | https://docs.textilecredit.com/ (docs site logo) | https://docs.textilecredit.com/textile-icon.svg | 29 Nov 2026 | Same mark as the app header's https://app.textilecredit.com/favicon.svg (32x32). The app's real "Textile" lettering is an inline SVG in the app.textilecredit.com header (`viewBox="401 0 1250 326.184"`, `fill="currentColor"`, no `xmlns`), so it is not a standalone file and was not saved. |
| `near-ai.svg` | NEAR AI | Primary wordmark "NEAR AI", colour (ink + blue). For light backgrounds. viewBox `0 0 449.1 85.04` | 5.28 | https://near.ai/brand | https://near.ai/branding/logos/primary/primary-color.svg | 29 Nov 2026 (copied from `design/brands/near-ai.svg`, collected 10 Nov 2026) | Kit: use colour marks for hero and marketing; monochrome for dense UI. Clear space 22% of logo height on all sides; minimum width 120 px. |
| (`x402.svg`, not saved) | x402 | Wordmark "x402", black (paths have no fill set). For light backgrounds. viewBox `0 0 486.3 187.4` | 2.59 | https://x402.org/brand-guidelines/ ("Download x402 Logos") | https://x402.org/wp-content/uploads/sites/10/2026/09/x402_logo.zip → `x402_logo_black.svg` (zip also has `x402_logo_white.svg` and PNGs) | 29 Nov 2026 | Guidelines: do not edit the logo; clear space X = 1/4 of the x-mark height on all sides; do not use in ways that suggest sponsorship, endorsement or affiliation; **"Please check in with us before using our logo on websites, products..."**; include attribution, e.g. "x402 and the x402 logo design are registered trademarks of the Linux Foundation." Ask x402 before shipping this on the landing page. |
| `lifi.svg` | LI.FI | Horizontal logo (icon + "LI.FI"), black (`#000`). For light backgrounds ("light" variant in the kit). viewBox `0 0 132 48` | 2.75 | https://li.fi/brand-guidelines | https://framerusercontent.com/assets/6Uucr4NyFNh6ZRPoVFbUGjuXtQs.zip (the page's download button) → `lifi_brand_assets/SVG/logo_lifi_light_horizontal.svg` | 29 Nov 2026 | Guidelines: always write the name LI.FI (all caps); the icon may be used alone, but the wordmark must never appear without the icon. Core colours Pink `#F7C2FF`, Blue `#5C67FF`. White version for dark backgrounds: `logo_lifi_dark_horizontal.svg` in the same zip. |

## Used on the landing

- `celo.svg`, `altana.svg`, `self.svg`, `textile-mark.svg` (with "Textile" set in Geist beside it), `near-ai.svg`, `lifi.svg`.
- **x402 is shown as text, not its logo:** x402's guidelines ask to be contacted before the logo is used on a website, so the file was downloaded to check it but not added here. Ask x402 first if the logo is wanted.
- **Textile's lockup (`textile-logo.svg`) is not used:** its wordmark is live font text, so the mark is shown with the name in our type instead.

## Not found

None. All seven brands have a saved file. Weak spots:

- **Self:** site asset, not a kit file; no viewBox (see note above).
- **Textile:** the lockup's wordmark is font text, not the official lettering (see note above).
- **Altana, Self, Textile:** no published brand guidelines found, so no usage rules to follow beyond common sense.

## Checks done

- All files downloaded with curl into a scratch folder first (zips listed, then only the needed SVG extracted; nothing executed).
- `file` reports every file as an SVG image (not HTML). No `<script>`, no event handlers, no external references (`href`, external `url(...)`, `<image>`); the only `url()` is Self's internal `#a` clip path.
- Each file rendered (macOS Quick Look) and shows the right brand.
