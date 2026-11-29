"use client";

import { useEffect, useRef, useState } from "react";

// "Two minutes with a Mind": the heading slides up word by word and the steps rise in when the
// section comes into view (like the Minds heading). The video plays on its own, muted and looping,
// like a moving picture; a click opens it full screen from the start with sound, and leaving full
// screen mutes it and lets it loop again. The film (48 s) is in `public/demo/` (#334): WebM (VP9)
// at 1080p from 768 px up and 720p on phones, an H.264 MP4 for browsers without WebM (older
// iPhones), and a poster frame. NEXT_PUBLIC_DEMO_VIDEO_URL, when set, replaces all of them. If no
// source plays, a placeholder shows instead. Reduced motion: no autoplay, no slide-ups.

const DEMO_URL = process.env.NEXT_PUBLIC_DEMO_VIDEO_URL;
const POSTER = "/demo/demo-poster.webp";
const TITLE = "Two minutes with a Mind";
const HOW = [
  ["Pick a Mind", "Choose a personality and give it a name."],
  ["Grant it a session", "Sign in with your wallet, connect your Altana wallet with a passkey and set a daily limit per stablecoin."],
  ["Stay in charge", "Every money move asks you first, unless you set a payment rule. Revoke the session any time."],
];

export function useInView<T extends Element>(threshold = 0.3) {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setSeen(true);
          io.disconnect();
        }
      },
      { threshold },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [threshold]);
  return [ref, seen] as const;
}

export function Demo() {
  const [headRef, seen] = useInView<HTMLDivElement>(0.4);
  const video = useRef<HTMLVideoElement>(null);
  // The committed film (public/demo/) showed the product before the Celo port and was removed on 29 Nov, so
  // without NEXT_PUBLIC_DEMO_VIDEO_URL there is nothing to play and the still with "coming soon" shows.
  const [missing, setMissing] = useState(!DEMO_URL);
  const words = TITLE.split(" ");

  // Back to the muted loop when full screen ends.
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    const onChange = () => {
      const full = document.fullscreenElement === v || (v as unknown as { webkitDisplayingFullscreen?: boolean }).webkitDisplayingFullscreen;
      if (!full) {
        v.muted = true;
        v.controls = false;
        v.loop = true;
        void v.play().catch(() => {});
      }
    };
    document.addEventListener("fullscreenchange", onChange);
    v.addEventListener("webkitendfullscreen", onChange);
    // Plays only while on screen (phones especially): paused once scrolled past.
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const io = new IntersectionObserver(([e]) => {
      if (document.fullscreenElement === v) return;
      if (e.isIntersecting && !reduced) void v.play().catch(() => {});
      else v.pause();
    }, { threshold: 0.2 });
    io.observe(v);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      v.removeEventListener("webkitendfullscreen", onChange);
      io.disconnect();
    };
  }, []);

  const open = async () => {
    const v = video.current;
    if (!v || missing) return;
    v.currentTime = 0;
    v.muted = false;
    v.loop = false;
    v.controls = true;
    try {
      if (v.requestFullscreen) await v.requestFullscreen();
      else (v as unknown as { webkitEnterFullscreen?: () => void }).webkitEnterFullscreen?.(); // iPhone
    } catch {
      /* full screen refused: it still plays with sound in place */
    }
    void v.play().catch(() => {});
  };

  return (
    // A light sheet with big rounded top corners, pulled up over the end of the night section.
    <div className="relative z-20 -mt-16 rounded-t-[40px] bg-[var(--color-bg)] md:-mt-24 md:rounded-t-[72px]">
    <section id="demo" className="mx-auto flex max-w-[1200px] flex-col gap-10 px-5 py-24">
      <div ref={headRef} className="flex flex-col items-center gap-3 text-center">
        <h2 className="max-w-[760px] text-[36px] font-medium leading-[1.08] tracking-[-1.2px] md:text-[48px]" aria-label={TITLE}>
          {words.map((w, i) => (
            <span key={i} className="inline-block overflow-hidden pb-[0.08em] align-bottom" aria-hidden="true">
              <span className={`inline-block ${seen ? "word-up" : "translate-y-full"}`} style={{ animationDelay: `${i * 70}ms` }}>
                {w}
              </span>
              {i < words.length - 1 && "\u00A0"}
            </span>
          ))}
        </h2>
      </div>

      <button
        type="button"
        onClick={open}
        disabled={missing}
        aria-label={missing ? "The demo video is coming soon" : "Play the demo full screen, with sound"}
        // Always 16:9 so nothing of the film is cut: as wide as the column, at most 1067 px (600 px
        // tall), centred. (A 600 px height cap on a full-width frame used to crop the top and bottom.)
        className={`group relative mx-auto aspect-video w-full max-w-[1067px] overflow-hidden rounded-[18px] bg-[#161614] md:rounded-[24px] ${seen ? "fade-in" : "opacity-0"}`}
        style={{ animationDelay: `${words.length * 70 + 150}ms` }}
      >
        {!missing && (
          <video
            ref={video}
            src={DEMO_URL}
            poster={POSTER}
            muted
            loop
            playsInline
            preload="none"
            onError={DEMO_URL ? () => setMissing(true) : undefined}
            className="absolute inset-0 h-full w-full object-cover"
          >
            {!DEMO_URL && (
              <>
                <source src="/demo/demo-1080.webm" type="video/webm" media="(min-width: 768px)" />
                <source src="/demo/demo-720.webm" type="video/webm" />
                {/* the last source failing means nothing can play */}
                <source src="/demo/demo-720.mp4" type="video/mp4" onError={() => setMissing(true)} />
              </>
            )}
          </video>
        )}
        {/* No video hosted yet (NEXT_PUBLIC_DEMO_VIDEO_URL unset and public/demo/ is not deployed): a still of
            the lawn and a quiet "coming soon", never a developer note or a play button that does nothing. */}
        {missing && (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/scenes/lawn-card.webp" alt="" aria-hidden="true" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
            <span className="absolute inset-0 grid place-items-center bg-black/35 text-[16px] font-medium text-white">The demo video is coming soon</span>
          </>
        )}
        {/* "Sound on" hint: the video is playing silently; a click opens it full screen with sound */}
        {!missing && <span className="btn-swipe btn-swipe-group absolute bottom-5 left-5 flex items-center gap-2 rounded-full bg-black/55 px-4 py-2 text-[14px] font-medium text-white backdrop-blur-md">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M7 4.5v15l13-7.5z" />
          </svg>
          Watch with sound
        </span>}
      </button>

      <div className="grid gap-5 md:grid-cols-3">
        {HOW.map(([t, d], k) => (
          <div
            key={t}
            className={`flex items-start gap-3.5 ${seen ? "rise-in" : "opacity-0"}`}
            style={{ animationDelay: `${words.length * 70 + 300 + k * 110}ms` }}
          >
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[var(--color-accent)] text-[13px] font-semibold text-[var(--color-on-accent)]">{k + 1}</span>
            <div className="text-left">
              <h3 className="text-[17px] font-medium">{t}</h3>
              <p className="text-[15px] leading-[1.45] text-[var(--color-text-2)]">{d}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
    </div>
  );
}
