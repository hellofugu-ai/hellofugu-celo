"use client";

import { useInView } from "./Demo";
import { I, Icon } from "./Sections";

// "Pay for what your Mind uses" (the Celo port, 29 Nov): pay as you go on prepaid credits, and what a Mind can
// do with money on Celo. Every number here is in the code or on chain: the price is the engine's token count
// times NEAR AI Cloud's live price per model plus CREDIT_MARKUP_PERCENT (10 by default, apps/be/src/config.ts),
// rounded up to a micro-USD (apps/be/src/credits.ts); $2 per charge and a $20 default daily cap are the Credits
// contract's limits (sc/README.md); the example is the live charge of 29 Nov 2026 on Celo Sepolia, before the
// mainnet launch, and MAINNET_TX is an owner's 0.1 USDC credit top-up on Celo mainnet (7 Dec 2026). Same reveal
// as the demo: the heading slides up word by word, the rest rises in. Reduced motion: no motion (globals.css).

const TITLE = "Pay for what your Mind uses";
const TX = "https://sepolia.celoscan.io/tx/0x0abb9778f2d21a75a5cec6d714b363eca2892810142ec7b96854278aaabd142c";
const MAINNET_TX = "https://celoscan.io/tx/0x4e03b1cb148ec8934994f10c412acc06ff348974d1489beb80269afb57b16193";

const STEPS: [string, string][] = [
  ["Top up credits", "Send USD₮ or USDC to the Credits contract on Celo, from your wallet or your Mind's. Withdraw what you don't use at any time."],
  ["Each reply is metered", "Tokens in and out, times NEAR AI Cloud's price for that model, plus a 10% markup. Charges settle on chain in batches, one per account for many replies."],
  ["Capped on chain", "No charge can be over $2, and your account never spends more than its daily cap: $20 unless you set your own."],
];

const TOOLS: [string, string][] = [
  ["Pay in stablecoins", "Bills and people, in USD₮ or USDC, from your Altana wallet."],
  ["Convert to local money", "Live Textile FX quotes for USD₮ to and from cNGN, IDRX, wARS, wBRL, wMXN and wCOP."],
  ["Move to other chains", "Bridge stablecoins with LI.FI routes."],
  ["Buy from other agents", "Services on the buy marketplace on Celo, each tied to an ERC-8004 agent, paid per request over x402."],
  ["Top up your credits", "From its wallet, in USD₮ or USDC, when you approve."],
];

export function PayAsYouGo() {
  const [headRef, seen] = useInView<HTMLDivElement>(0.4);
  const words = TITLE.split(" ");
  const later = (ms: number) => ({ animationDelay: `${words.length * 70 + ms}ms` });
  return (
    <section id="pricing" className="mx-auto flex max-w-[1200px] flex-col gap-10 px-5 pb-24">
      <div ref={headRef} className="flex flex-col items-center gap-3 text-center">
        <h2 className="max-w-[760px] text-[36px] font-medium leading-[1.08] tracking-[-1.2px] md:text-[48px]" aria-label={TITLE}>
          {words.map((w, i) => (
            <span key={i} className="inline-block overflow-hidden pb-[0.08em] align-bottom" aria-hidden="true">
              <span className={`inline-block ${seen ? "word-up" : "translate-y-full"}`} style={{ animationDelay: `${i * 70}ms` }}>
                {w}
              </span>
              {i < words.length - 1 && " "}
            </span>
          ))}
        </h2>
        <p className={`max-w-[600px] text-[17px] leading-[1.5] text-[var(--color-text-2)] ${seen ? "rise-in" : "opacity-0"}`} style={later(80)}>
          No subscription. You top up prepaid credits, and each reply costs what it used, at the model&apos;s own price.
        </p>
      </div>

      <div className="grid gap-5 md:grid-cols-3">
        {STEPS.map(([t, d], k) => (
          <div key={t} className={`flex flex-col gap-2 rounded-[24px] bg-[var(--color-surface)] p-6 sm:p-8 ${seen ? "rise-in" : "opacity-0"}`} style={later(200 + k * 110)}>
            <span className="grid size-7 place-items-center rounded-full bg-[var(--color-accent)] text-[13px] font-semibold text-[var(--color-on-accent)]">{k + 1}</span>
            <h3 className="mt-2 text-[20px] font-medium">{t}</h3>
            <p className="text-[15px] leading-[1.45] text-[var(--color-text-2)]">{d}</p>
          </div>
        ))}
      </div>

      {/* The live charge: one real reply, its provider cost and what was charged on chain. */}
      <div className={`flex flex-col gap-4 rounded-[24px] border border-[var(--color-border)] p-6 sm:p-8 md:flex-row md:items-center md:justify-between ${seen ? "rise-in" : "opacity-0"}`} style={later(560)}>
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium uppercase tracking-[0.14em] text-[var(--color-text-3)]">A real reply, 29 Nov 2026</span>
          <p className="max-w-[640px] text-[16px] leading-[1.5]">
            <b className="font-medium">z-ai/glm-5.3-flash</b>, 6,768 tokens in and 44 out. NEAR AI Cloud&apos;s price: $0.00056344. Charged on Celo Sepolia, our test run before mainnet: <b className="font-medium">$0.00062</b>.
          </p>
        </div>
        <a href={TX} target="_blank" rel="noopener noreferrer" className="hero-btn hero-btn-ghost hero-btn-lg shrink-0 justify-center">
          See the transaction <I d={Icon.arrow} size={16} />
        </a>
      </div>

      <div className={`flex flex-col gap-5 ${seen ? "rise-in" : "opacity-0"}`} style={later(680)}>
        <h3 className="text-center text-[24px] font-medium tracking-[-0.6px]">What a Mind can do with money on Celo</h3>
        <ul className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-5">
          {TOOLS.map(([t, d]) => (
            <li key={t} className="flex flex-col gap-1">
              <span className="flex items-center gap-2 text-[16px] font-medium">
                <I d={Icon.check} size={15} className="text-[var(--color-text-2)]" /> {t}
              </span>
              <span className="text-[14px] leading-[1.45] text-[var(--color-text-2)]">{d}</span>
            </li>
          ))}
        </ul>
        <p className="text-center text-[14px] text-[var(--color-text-2)]">
          Every money move asks you first, unless you set a payment rule. Live on Celo mainnet since 7 Dec 2026:{" "}
          <a href={MAINNET_TX} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 hover:text-[var(--color-text)]">
            see a credit top-up
          </a>
          .
        </p>
      </div>
    </section>
  );
}
