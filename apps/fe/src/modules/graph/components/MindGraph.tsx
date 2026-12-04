"use client"

import { useEffect, useRef } from "react"
import { cn } from "cn"
import { setFlag } from "@/modules/onboarding/data/progress"
import { wheelPan, wheelPixels, wheelZoomFactor } from "@/modules/builder/hooks/useCanvasView"
import { APPS } from "@/modules/connections/data/apps"
import type { GraphLink, GraphNode } from "@/modules/graph/data/graph"
import { stepSim, syncSim, type Sim } from "@/modules/graph/data/sim"
import { MEDIA } from "@/lib/media"
import { clampZoom, framing, toWorld as worldAt, zoomAround } from "@/modules/graph/data/camera"
import { readColors, FILL } from "@/modules/graph/data/colors"

// The Mind Graph drawn on a plain canvas (Ancung, 10 Nov: Obsidian-like, no library): bubbles that
// settle with a small force layout, lines that carry moving dots while a tool runs, rings that
// pulse with the result, the apps' own logos, an aqua torch on the lines under the mouse, drag to
// move a bubble, drag the background to pan, and the wheel to zoom. Hover dims nothing (Ancung,
// 10 Nov: dimming the rest felt odd); the hovered label turns bold.

type Props = {
  mindId: string
  nodes: GraphNode[]
  links: GraphLink[]
  avatarSrc: string
  selected: string | null
  onSelect: (id: string | null) => void
  label: string
  /** Nodes the reply on screen (or the last one) used: their paths from the Mind stay lit. */
  trail?: string[]
  /** The reply is still streaming: the trail carries moving dots. */
  live?: boolean
  /** The run on screen. Only its changes pulse; history loading in never does. */
  run?: string | null
  className?: string
}

/** Each Mind's last layout and camera, kept across mounts of the chat page. */
const KEPT = new Map<string, { sim: Sim; view: { x: number; y: number; k: number; auto: boolean } }>()

/** How long a finished state keeps glowing (ms). */
const AFTERGLOW = { ok: 1600, error: 4000, denied: 4000 } as const
// The live view's entrance: from 1.35 times the frame's zoom out to it, over 700 ms, ease-out.
const ENTER_ZOOM = 1.35
const ENTER_MS = 700
/** How long a frame may spend settling a new layout, so the page never freezes for it. */
const SETTLE_BUDGET_MS = 6
// The magnet: bubbles within 120 screen px of the cursor move toward it, up to a third of the
// way when right under it, fading to nothing at the edge, at most 8 units.
const MAGNET_REACH = 120
// One + or - key press.
const KEY_ZOOM = 1.25
const MAGNET_PULL = 0.35
const MAGNET_MAX = 8

export function MindGraph({ mindId, nodes, links, avatarSrc, selected, onSelect, label, trail = [], live = false, run = null, className }: Props) {
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const logos = useRef<HTMLDivElement>(null)
  // The layout and the camera outlive the component, per Mind: sending from New chat moves to the
  // thread's URL and mounts a new chat page, which replayed the whole settling (Ancung, 10 Nov).
  const sim = useRef<Sim | null>(KEPT.get(mindId)?.sim ?? null)
  const data = useRef({ nodes, links, selected, trail, live })
  // When this page saw each node's state change (performance clock). Pulses are timed from here,
  // not from the event's own time, which comes from the server's clock and can arrive late
  // (Ancung, 10 Nov: a 1 s calendar call never lit up).
  const seen = useRef(new Map<string, { key: string; at: number }>())
  // The camera kept from the last chat, but always back on automatic framing: a zoom or a click on
  // a bubble (which zooms to it) used to stick, so every chat opened after it was zoomed into the
  // Mind (Ancung, 11 Nov). The layout itself is kept, so nothing replays.
  const view = useRef({ ...(KEPT.get(mindId)?.view ?? { x: 0, y: 0, k: 1 }), auto: true })
  // The node the camera is gliding to after a click (Axel, via Ancung, 10 Nov: zoom to it).
  const focus = useRef<string | null>(null)
  const lastSelected = useRef<string | null>(null)
  // Frame the layout at once on the next draw, instead of easing toward it. A page that finds a
  // kept layout frames it at once too, without a glide.
  const snap = useRef(false)
  // Fit was pressed: glide to the frame until there.
  const fitting = useRef(false)
  // How many bubbles the camera last framed, so a change reframes it.
  const framedCount = useRef(0)
  // A layout to settle before it is drawn, a slice each frame (see SETTLE_BUDGET_MS).
  const pendingSettle = useRef(false)
  // The entrance zoom out: null when none, -1 waiting for the first frame, else when it started.
  // Every chat page plays it over the kept layout (Ancung, 11 Nov: like stepping into the chat);
  // the layout itself stays put, so nothing jiggles.
  const entering = useRef<number | null>(KEPT.has(mindId) ? -1 : null)
  // No layout kept for this Mind yet: its first real frame on this page gets the entrance, even if
  // the very first graph held only the Mind.
  const fresh = useRef(!KEPT.has(mindId))
  const hover = useRef<string | null>(null)
  // How far each bubble leans toward the cursor right now (drawn only), and whether one is dragged.
  const magnet = useRef(new Map<string, { x: number; y: number }>())
  const dragging = useRef(false)
  // Where the cursor is, in graph space, for the torch on the lines.
  const torch = useRef<{ x: number; y: number } | null>(null)
  const images = useRef(new Map<string, HTMLImageElement>())
  const select = useRef(onSelect)
  useEffect(() => {
    select.current = onSelect
  }, [onSelect])
  const mind = `mind:${mindId}`

  // New data: keep the bodies that stay, warm the layout up a little.
  useEffect(() => {
    data.current = { nodes, links, selected, trail, live }
    if (selected && selected !== lastSelected.current) {
      focus.current = selected
      view.current.auto = false
    }
    lastSelected.current = selected
    const first = sim.current === null
    const before = sim.current?.bodies.size ?? 0
    sim.current = syncSim(sim.current, nodes, links, mind)
    // The first graph of this Mind on this page shows settled and framed at once: no bounce, no
    // zoom out (Ancung, 11 Nov). So does a graph that grows by several bubbles at once: the first
    // one often holds only the Mind, before its skills and history arrive, and they then piled in
    // and bounced into place (Ancung, 11 Nov: "too much jiggle"). One or two new ones only nudge it.
    const grew = sim.current.bodies.size - before
    if ((first && nodes.length > 1) || grew >= 3) {
      // Settled in slices by the draw loop (SETTLE_BUDGET_MS a frame), not here at once: 35
      // bubbles took 23 to 58 ms on a laptop, so a phone would freeze for a few hundred. A graph
      // that isn't on screen doesn't draw, so it doesn't settle either.
      pendingSettle.current = true
      // Frame it at once only while the graph is opening (nothing but the Mind before). Later, the
      // camera glides to the new frame, and only if the owner hasn't moved it: snapping during a
      // reply read as the graph zooming by itself (Ancung, 11 Nov).
      // The very first graph of this Mind on the page comes in with a zoom out (ENTER_MS); a page
      // that finds the layout kept, or one still opening, frames at once.
      if (fresh.current) {
        fresh.current = false
        entering.current = -1
      } else if (before <= 1 && entering.current === null) snap.current = true
      else fitting.current = true
    }
    const now = performance.now()
    for (const n of nodes) {
      const key = `${n.state ?? ""}:${n.at ?? ""}`
      const old = seen.current.get(n.id)
      // Only the run on screen pulses. History arriving after the first draw also changes states,
      // and lit up the whole graph on open (Ancung, 10 Nov).
      const mine = Boolean(run && n.run === run)
      if (!old || old.key !== key) seen.current.set(n.id, { key, at: mine ? now : -Infinity })
    }
  }, [nodes, links, selected, trail, live, run, mind])

  // The avatar and the apps' logos as images the canvas can draw.
  useEffect(() => {
    const load = (key: string, src: string) => {
      const img = new Image()
      img.src = src
      images.current.set(key, img)
    }
    load("avatar", avatarSrc)
    const box = logos.current
    if (!box) return
    for (const wrapEl of box.querySelectorAll<HTMLElement>("[data-wrap]")) {
      const el = wrapEl.querySelector("svg")
      if (!el) continue
      const svg = el.cloneNode(true) as SVGSVGElement
      svg.setAttribute("width", "64")
      svg.setAttribute("height", "64")
      load(`app:${wrapEl.dataset.wrap}`, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`)
    }
  }, [avatarSrc])

  useEffect(() => {
    const cv = canvas.current
    const box = wrap.current
    if (!cv || !box) return
    const ctx = cv.getContext("2d")
    if (!ctx) return
    // The same ref objects, named for the cleanup that keeps them per Mind.
    const layout = sim
    const camera = view
    let colors = readColors()
    let font = getComputedStyle(document.body).fontFamily
    const still = window.matchMedia(MEDIA.reducedMotion)
    let size = { w: 0, h: 0, dpr: 1 }
    let frame = 0
    let visible = true

    const resize = () => {
      const r = box.getBoundingClientRect()
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      size = { w: r.width, h: r.height, dpr }
      cv.width = Math.round(r.width * dpr)
      cv.height = Math.round(r.height * dpr)
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(box)
    // Theme changes swap the class on <html>.
    const mo = new MutationObserver(() => {
      colors = readColors()
      font = getComputedStyle(document.body).fontFamily
    })
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] })
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting))
    io.observe(box)

    const toWorld = (px: number, py: number) => worldAt(view.current, size, { x: px, y: py })
    const hit = (px: number, py: number) => {
      const p = toWorld(px, py)
      let best: string | null = null
      let bestD = Infinity
      for (const b of sim.current?.bodies.values() ?? []) {
        const d = Math.hypot(b.x - p.x, b.y - p.y)
        if (d < b.r + 6 / view.current.k && d < bestD) {
          best = b.id
          bestD = d
        }
      }
      return best
    }

    // Fit the layout in the box until the user moves the view themselves.
    const fit = () => {
      const bodies = [...(sim.current?.bodies.values() ?? [])]
      if (!bodies.length || !size.w) return
      let x0 = Infinity
      let y0 = Infinity
      let x1 = -Infinity
      let y1 = -Infinity
      for (const b of bodies) {
        x0 = Math.min(x0, b.x - b.r)
        y0 = Math.min(y0, b.y - b.r)
        x1 = Math.max(x1, b.x + b.r)
        y1 = Math.max(y1, b.y + b.r + 16)
      }
      const to = framing({ x0, y0, x1, y1 }, size)
      const v = view.current
      // The Mind alone is no frame: zooming to it is what stuck when a chat page opened before the
      // other bubbles were back (Ancung, 11 Nov). Wait for them, keeping a pending snap.
      if (bodies.length <= 1) return
      // The entrance (Ancung, 11 Nov): start a little zoomed in on the frame's middle and ease out
      // to it, fast at first and slowing at the end. Reduced motion frames at once.
      if (entering.current !== null && !still.matches) {
        const now = performance.now()
        if (entering.current < 0) entering.current = now
        const p = Math.min(1, (now - entering.current) / ENTER_MS)
        const e = 1 - (1 - p) ** 4
        const from = ENTER_ZOOM + (1 - ENTER_ZOOM) * e
        // Scaling the frame about the panel's middle keeps the same spot in the middle.
        v.k = to.k * from
        v.x = to.x * from
        v.y = to.y * from
        if (p >= 1) entering.current = null
        return
      }
      if (entering.current !== null) {
        entering.current = null
        snap.current = true
      }
      if (snap.current) {
        snap.current = false
        v.k = to.k
        v.x = to.x
        v.y = to.y
        return
      }
      // Ease toward the frame a little every frame; reduced motion jumps.
      const t = still.matches ? 1 : 0.12
      v.k += (to.k - v.k) * t
      v.x += (to.x - v.x) * t
      v.y += (to.y - v.y) * t
      // Fit glides until it's there, then stops (the layout may be still the whole time).
      if (Math.abs(to.k - v.k) < 0.001 && Math.hypot(to.x - v.x, to.y - v.y) < 0.5) fitting.current = false
    }

    // The chain of links from the Mind to a node, for the moving dots.
    const pathTo = (id: string) => {
      const parent = new Map(data.current.links.map((l) => [l.target, l.source]))
      const out: string[] = [id]
      let at = id
      for (let i = 0; i < 6 && at !== mind; i++) {
        const p = parent.get(at)
        if (!p) break
        out.unshift(p)
        at = p
      }
      return out
    }

    const draw = (now: number) => {
      const s = sim.current
      if (!s) return
      const kinds = new Map(data.current.nodes.map((n) => [n.id, n.kind]))
      if (pendingSettle.current) {
        const until = now + SETTLE_BUDGET_MS
        let warm = true
        while (warm && performance.now() < until) warm = stepSim(s, kinds)
        // Not still yet: nothing drawn this frame, the rest next frame. Then it appears settled.
        if (warm) {
          ctx.setTransform(1, 0, 0, 1, 0, 0)
          ctx.clearRect(0, 0, cv.width, cv.height)
          return
        }
        pendingSettle.current = false
      }
      const moving = stepSim(s, kinds)
      // While the camera is automatic, a change in how many bubbles there are reframes it (gliding),
      // so bubbles that come back one or two at a time are never left outside it.
      if (view.current.auto && s.bodies.size !== framedCount.current && s.bodies.size > 1) {
        framedCount.current = s.bodies.size
        fitting.current = true
      }
      if (view.current.auto && (moving || snap.current || fitting.current || entering.current !== null || now < 1500)) fit()
      // Glide to the picked node and zoom in a little; a jump with reduced motion.
      const f = focus.current ? s.bodies.get(focus.current) : null
      if (f) {
        const v0 = view.current
        const k = Math.max(v0.k, 1.6)
        const tx = -f.x * k
        const ty = -f.y * k
        const e = still.matches ? 1 : 0.14
        v0.k += (k - v0.k) * e
        v0.x += (tx - v0.x) * e
        v0.y += (ty - v0.y) * e
        if (Math.abs(tx - v0.x) < 0.5 && Math.abs(ty - v0.y) < 0.5 && Math.abs(k - v0.k) < 0.005) focus.current = null
      }
      // The cursor is a magnet anywhere on the canvas (Ancung, 11 Nov): every bubble within its
      // reach leans toward it, the nearer the stronger, and eases back when it leaves; the lines
      // follow their bubbles. Drawn only: the layout never sees it.
      const field = MAGNET_REACH / view.current.k
      for (const [id, b] of s.bodies) {
        const o = magnet.current.get(id) ?? { x: 0, y: 0 }
        const t = torch.current
        let tx = 0
        let ty = 0
        const away = t ? Math.hypot(t.x - b.x, t.y - b.y) : Infinity
        if (t && away < field && !dragging.current && !still.matches) {
          const pull = MAGNET_PULL * (1 - away / field) ** 2
          const dx = (t.x - b.x) * pull
          const dy = (t.y - b.y) * pull
          const d = Math.hypot(dx, dy)
          const m = d > MAGNET_MAX ? MAGNET_MAX / d : 1
          tx = dx * m
          ty = dy * m
        }
        o.x += (tx - o.x) * 0.2
        o.y += (ty - o.y) * 0.2
        if (Math.abs(o.x) < 0.01 && Math.abs(o.y) < 0.01 && tx === 0 && ty === 0) magnet.current.delete(id)
        else magnet.current.set(id, o)
      }
      for (const [id, o] of magnet.current) {
        const b = s.bodies.get(id)
        if (b) (b.x += o.x), (b.y += o.y)
      }
      const { w, h, dpr } = size
      const v = view.current
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      ctx.setTransform(dpr * v.k, 0, 0, dpr * v.k, dpr * (w / 2 + v.x), dpr * (h / 2 + v.y))

      const byId = new Map(data.current.nodes.map((n) => [n.id, n]))
      const sinceSeen = (n: GraphNode) => now - (seen.current.get(n.id)?.at ?? -Infinity)
      const glowing = (n: GraphNode) =>
        n.state === "running" || n.state === "waiting" || (n.state !== undefined && sinceSeen(n) < AFTERGLOW[n.state])
      // The links on the way from the Mind to every node this reply used.
      const trailLinks = new Set<string>()
      for (const id of data.current.trail) {
        const path = pathTo(id)
        for (let i = 0; i < path.length - 1; i++) trailLinks.add(`${path[i]}>${path[i + 1]}`)
      }
      const onTrail = new Set(data.current.trail)
      const stateColor = (n: GraphNode) =>
        n.state === "running" ? colors.info : n.state === "waiting" ? colors.warning : n.state === "ok" ? colors.success : colors.danger

      // Lines.
      for (const l of data.current.links) {
        const a = s.bodies.get(l.source)
        const b = s.bodies.get(l.target)
        const t = byId.get(l.target)
        if (!a || !b || !t) continue
        const on = glowing(t)
        const path = trailLinks.has(`${l.source}>${l.target}`)
        ctx.globalAlpha = on ? 0.95 : path ? (data.current.live ? 0.9 : 0.55) : 0.5
        ctx.strokeStyle = on ? stateColor(t) : path ? colors.info : colors.line
        ctx.lineWidth = (on || path ? 2.2 : 1.1) / v.k
        ctx.beginPath()
        ctx.moveTo(a.x, a.y)
        ctx.lineTo(b.x, b.y)
        ctx.stroke()
      }

      // A torch under the cursor (Ancung, 10 Nov): the parts of the lines near it catch an aqua
      // light that fades out with distance, as if the pointer shone on them.
      const tp = torch.current
      if (tp) {
        const reach = 90 / v.k
        const g = ctx.createRadialGradient(tp.x, tp.y, 0, tp.x, tp.y, reach)
        g.addColorStop(0, colors.glow)
        // Fade to the same aqua at zero alpha, not "transparent" (black), so no grey band shows.
        g.addColorStop(1, /^#[0-9a-f]{6}$/i.test(colors.glow) ? `${colors.glow}00` : "transparent")
        ctx.save()
        ctx.strokeStyle = g
        ctx.lineWidth = 2.4 / v.k
        ctx.shadowColor = colors.glow
        ctx.shadowBlur = 8 * dpr
        ctx.globalAlpha = 1
        ctx.beginPath()
        for (const l of data.current.links) {
          const a = s.bodies.get(l.source)
          const b = s.bodies.get(l.target)
          if (!a || !b) continue
          // Only lines that pass within reach of the cursor.
          const ex = b.x - a.x
          const ey = b.y - a.y
          const t = Math.max(0, Math.min(1, ((tp.x - a.x) * ex + (tp.y - a.y) * ey) / (ex * ex + ey * ey || 1)))
          if (Math.hypot(tp.x - (a.x + ex * t), tp.y - (a.y + ey * t)) > reach) continue
          ctx.moveTo(a.x, a.y)
          ctx.lineTo(b.x, b.y)
        }
        ctx.stroke()
        ctx.restore()
      }

      // While the reply streams, slow dots keep flowing along its whole trail.
      if (!still.matches && data.current.live) {
        ctx.fillStyle = colors.info
        for (const id of data.current.trail) {
          const n = byId.get(id)
          if (!n || n.state === "running" || n.state === "waiting") continue
          const path = pathTo(id)
          for (let i = 0; i < path.length - 1; i++) {
            const a = s.bodies.get(path[i])
            const b = s.bodies.get(path[i + 1])
            if (!a || !b) continue
            for (let j = 0; j < 2; j++) {
              const p = (now / 1600 + j / 2 + i * 0.23) % 1
              ctx.globalAlpha = 0.7 * Math.sin(p * Math.PI)
              ctx.beginPath()
              ctx.arc(a.x + (b.x - a.x) * p, a.y + (b.y - a.y) * p, 2 / v.k, 0, Math.PI * 2)
              ctx.fill()
            }
          }
        }
      }

      // Dots travelling from the Mind to a tool that is working (or waiting on the owner).
      if (!still.matches) {
        for (const n of data.current.nodes) {
          if (n.state !== "running" && n.state !== "waiting") continue
          const path = pathTo(n.id)
          ctx.fillStyle = stateColor(n)
          for (let i = 0; i < path.length - 1; i++) {
            const a = s.bodies.get(path[i])
            const b = s.bodies.get(path[i + 1])
            if (!a || !b) continue
            for (let j = 0; j < 3; j++) {
              const p = ((now / (n.state === "waiting" ? 1800 : 900)) + j / 3 + i * 0.17) % 1
              ctx.globalAlpha = Math.sin(p * Math.PI)
              ctx.beginPath()
              ctx.arc(a.x + (b.x - a.x) * p, a.y + (b.y - a.y) * p, 2.4 / v.k, 0, Math.PI * 2)
              ctx.fill()
            }
          }
        }
      }

      // Bubbles.
      for (const n of data.current.nodes) {
        const b = s.bodies.get(n.id)
        if (!b) continue
        ctx.globalAlpha = 1

        if (glowing(n)) {
          const c = stateColor(n)
          const since = sinceSeen(n)
          const loop = n.state === "running" ? (now % 1200) / 1200 : n.state === "waiting" ? 0.5 + 0.5 * Math.sin(now / 400) : Math.min(1, since / 900)
          // A soft halo, then a ring that grows and fades.
          ctx.fillStyle = c
          ctx.globalAlpha = 0.18 * (n.state === "running" || n.state === "waiting" ? 1 : 1 - loop)
          ctx.beginPath()
          ctx.arc(b.x, b.y, b.r + 9, 0, Math.PI * 2)
          ctx.fill()
          if (!still.matches) {
            ctx.strokeStyle = c
            ctx.lineWidth = 2 / v.k
            ctx.globalAlpha = 0.8 * (1 - loop)
            ctx.beginPath()
            ctx.arc(b.x, b.y, b.r + 3 + loop * 16, 0, Math.PI * 2)
            ctx.stroke()
          }
          ctx.globalAlpha = 1
        }

        if (n.kind === "mind") {
          const img = images.current.get("avatar")
          ctx.save()
          ctx.beginPath()
          ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2)
          ctx.fillStyle = colors.surface
          ctx.fill()
          ctx.clip()
          if (img?.complete && img.naturalWidth) ctx.drawImage(img, b.x - b.r, b.y - b.r, b.r * 2, b.r * 2)
          ctx.restore()
          ctx.strokeStyle = colors.fg
          ctx.lineWidth = 2 / v.k
          ctx.beginPath()
          ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2)
          ctx.stroke()
        } else {
          ctx.fillStyle = colors[FILL[n.kind]]
          ctx.beginPath()
          ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2)
          ctx.fill()
          if (n.kind === "app") {
            ctx.strokeStyle = colors.line
            ctx.lineWidth = 1 / v.k
            ctx.stroke()
            const img = images.current.get(`app:${n.app}`)
            const s2 = b.r * 1.15
            if (img?.complete && img.naturalWidth) ctx.drawImage(img, b.x - s2 / 2, b.y - s2 / 2, s2, s2)
            else if (n.app === "mail") {
              ctx.fillStyle = colors.app
              ctx.beginPath()
              ctx.arc(b.x, b.y, b.r * 0.45, 0, Math.PI * 2)
              ctx.fill()
            }
          }
        }

        if (onTrail.has(n.id) && n.kind !== "mind" && !glowing(n)) {
          ctx.strokeStyle = colors.info
          ctx.lineWidth = 1.6 / v.k
          ctx.globalAlpha = data.current.live ? 0.9 : 0.55
          ctx.beginPath()
          ctx.arc(b.x, b.y, b.r + 3.5 / v.k, 0, Math.PI * 2)
          ctx.stroke()
          ctx.globalAlpha = 1
        }

        if (n.id === data.current.selected) {
          ctx.strokeStyle = colors.fg
          ctx.lineWidth = 2 / v.k
          ctx.beginPath()
          ctx.arc(b.x, b.y, b.r + 4, 0, Math.PI * 2)
          ctx.stroke()
        }

        ctx.globalAlpha = 1
      }

      // Labels last, over every bubble and line, each with an outline in the panel's colour so it
      // stays readable where lines cross it (Ancung, 10 Nov: Google Meet hid "Omaga"). Tools get
      // a quieter label instead of none, so a blue dot always says what it is.
      ctx.textAlign = "center"
      ctx.textBaseline = "top"
      ctx.lineJoin = "round"
      for (const n of data.current.nodes) {
        const b = s.bodies.get(n.id)
        if (!b) continue
        const strong = hover.current === n.id || n.id === data.current.selected || glowing(n)
        const px = (n.kind === "mind" ? 13 : n.kind === "tool" ? 10.5 : 11.5) / Math.max(0.8, v.k)
        ctx.font = `${n.kind === "mind" || strong ? 600 : 500} ${px}px ${font}`
        ctx.globalAlpha = 1
        ctx.strokeStyle = colors.bg
        ctx.lineWidth = 4 / v.k
        const y = b.y + b.r + 5 / v.k
        ctx.strokeText(n.label, b.x, y)
        ctx.fillStyle = strong || n.kind === "mind" ? colors.fg : n.kind === "tool" ? colors.faint : colors.muted
        ctx.fillText(n.label, b.x, y)
      }
      ctx.globalAlpha = 1
      for (const [id, o] of magnet.current) {
        const b = s.bodies.get(id)
        if (b) (b.x -= o.x), (b.y -= o.y)
      }
    }

    const loop = (now: number) => {
      if (visible && !document.hidden) draw(now)
      frame = requestAnimationFrame(loop)
    }
    frame = requestAnimationFrame(loop)

    // Pointer: drag a bubble, drag the background to pan, click to pick, pinch with two fingers
    // to zoom (Ancung, 10 Nov), around the point between them, moving both to pan.
    let drag: { id: string | null; x: number; y: number; moved: boolean; vx: number; vy: number } | null = null
    const touches = new Map<number, { x: number; y: number }>()
    let pinch: { d: number; mx: number; my: number; k: number; vx: number; vy: number } | null = null
    const startPinch = () => {
      const [a, b] = [...touches.values()]
      const v = view.current
      pinch = { d: Math.hypot(b.x - a.x, b.y - a.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, k: v.k, vx: v.x, vy: v.y }
      // A second finger ends a bubble drag; the bubble goes back into the layout.
      const s0 = sim.current
      if (drag?.id && s0 && drag.id !== mind) {
        const body = s0.bodies.get(drag.id)
        if (body) body.pinned = false
      }
      dragging.current = false
      drag = null
      v.auto = false
      focus.current = null
    }
    const local = (e: PointerEvent | WheelEvent) => {
      const r = cv.getBoundingClientRect()
      return { x: e.clientX - r.left, y: e.clientY - r.top }
    }
    const down = (e: PointerEvent) => {
      // Dragging on the graph moves the graph, not the drawer it sits in on phones.
      e.stopPropagation()
      const p = local(e)
      cv.setPointerCapture(e.pointerId)
      if (e.pointerType === "touch") {
        touches.set(e.pointerId, p)
        if (touches.size === 2) return startPinch()
        if (touches.size > 2) return
      }
      setFlag("live")
      const id = space || e.button === 1 ? null : hit(p.x, p.y)
      if (e.button === 1) e.preventDefault()
      dragging.current = true
      drag = { id, x: p.x, y: p.y, moved: false, vx: view.current.x, vy: view.current.y }
      cv.style.cursor = "grabbing"
    }
    const move = (e: PointerEvent) => {
      const p = local(e)
      if (e.pointerType === "mouse") torch.current = toWorld(p.x, p.y)
      if (e.pointerType === "touch" && touches.has(e.pointerId)) touches.set(e.pointerId, p)
      if (pinch && touches.size >= 2) {
        const [a, b] = [...touches.values()]
        const v = view.current
        const k = clampZoom(pinch.k * (Math.hypot(b.x - a.x, b.y - a.y) / pinch.d))
        // Keep the point that was under the fingers' middle under it, wherever they move.
        const next = zoomAround({ x: pinch.vx, y: pinch.vy, k: pinch.k }, size, { x: pinch.mx, y: pinch.my }, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, k)
        v.k = next.k
        v.x = next.x
        v.y = next.y
        return
      }
      if (!drag) {
        const id = hit(p.x, p.y)
        if (id !== hover.current) hover.current = id
        cv.style.cursor = id ? "pointer" : "grab"
        return
      }
      if (Math.hypot(p.x - drag.x, p.y - drag.y) > 3) drag.moved = true
      if (!drag.moved) return
      const s = sim.current
      if (drag.id && s) {
        const b = s.bodies.get(drag.id)
        if (b) {
          const w = toWorld(p.x, p.y)
          b.x = w.x
          b.y = w.y
          b.vx = 0
          b.vy = 0
          b.pinned = true
          // Keep it warm while dragging, so linked bubbles follow like rubber bands (Obsidian).
          s.alpha = Math.max(s.alpha, 0.6)
        }
      } else {
        view.current.auto = false
        focus.current = null
        view.current.x = drag.vx + (p.x - drag.x)
        view.current.y = drag.vy + (p.y - drag.y)
      }
    }
    const up = (e: PointerEvent) => {
      if (e.pointerType === "touch") {
        touches.delete(e.pointerId)
        if (pinch) {
          // Lifting a finger ends the pinch; the next touch starts fresh.
          if (touches.size < 2) pinch = null
          return
        }
      }
      if (!drag) return
      const s = sim.current
      if (drag.id && s && drag.id !== mind) {
        const b = s.bodies.get(drag.id)
        if (b) b.pinned = false
        // Let go: it springs back into place.
        s.alpha = Math.max(s.alpha, 0.7)
      }
      if (!drag.moved) select.current(drag.id)
      dragging.current = false
      drag = null
      cv.style.cursor = hover.current ? "pointer" : "grab"
    }
    const leave = () => {
      torch.current = null
      if (!drag) hover.current = null
    }
    // The wheel works like the Builder's canvas (Ancung, 11 Nov): scroll or two fingers pan,
    // Shift + scroll pans sideways, Ctrl/Cmd + scroll or a trackpad pinch (sent as Ctrl + wheel)
    // zooms around the pointer.
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const v = view.current
      const { dx, dy } = wheelPixels(e)
      if (e.ctrlKey || e.metaKey) {
        const p = local(e)
        const next = zoomAround(v, size, p, p, clampZoom(v.k * wheelZoomFactor(dy)))
        v.k = next.k
        v.x = next.x
        v.y = next.y
      } else {
        const pan = wheelPan({ dx, dy, shift: e.shiftKey })
        v.x -= pan.x
        v.y -= pan.y
      }
      v.auto = false
      focus.current = null
    }
    // Space + drag or the middle button pans even over a bubble, as in the Builder.
    let space = false
    const keyDown = (e: KeyboardEvent) => {
      if (e.code === "Space" && cv.matches(":hover") && !isTyping(e.target)) {
        e.preventDefault()
        space = true
        cv.style.cursor = "grab"
      }
    }
    const keyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") space = false
    }
    window.addEventListener("keydown", keyDown)
    window.addEventListener("keyup", keyUp)
    cv.addEventListener("pointerdown", down)
    cv.addEventListener("pointermove", move)
    cv.addEventListener("pointerup", up)
    cv.addEventListener("pointercancel", up)
    cv.addEventListener("pointerleave", leave)
    cv.addEventListener("wheel", wheel, { passive: false })
    cv.style.cursor = "grab"

    return () => {
      cancelAnimationFrame(frame)
      if (layout.current) KEPT.set(mindId, { sim: layout.current, view: { ...camera.current } })
      ro.disconnect()
      mo.disconnect()
      io.disconnect()
      cv.removeEventListener("pointerdown", down)
      cv.removeEventListener("pointermove", move)
      cv.removeEventListener("pointerup", up)
      cv.removeEventListener("pointercancel", up)
      cv.removeEventListener("pointerleave", leave)
      cv.removeEventListener("wheel", wheel)
      window.removeEventListener("keydown", keyDown)
      window.removeEventListener("keyup", keyUp)
    }
  }, [mind, mindId])

  return (
    <div
      ref={wrap}
      tabIndex={0}
      aria-label={`${label}. Plus and minus zoom, 0 shows it at 100%, 1 fits it.`}
      onKeyDown={(e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return
        const v = view.current
        const zoomTo = (k: number) => {
          const box = wrap.current?.getBoundingClientRect()
          if (!box) return
          const mid = { x: box.width / 2, y: box.height / 2 }
          const next = zoomAround(v, { w: box.width, h: box.height }, mid, mid, clampZoom(k))
          Object.assign(v, next, { auto: false })
          focus.current = null
        }
        if (e.key === "+" || e.key === "=") zoomTo(v.k * KEY_ZOOM)
        else if (e.key === "-" || e.key === "_") zoomTo(v.k / KEY_ZOOM)
        else if (e.key === "0") zoomTo(1)
        else if (e.key === "1" || e.key === "f") {
          focus.current = null
          v.auto = true
          fitting.current = true
        } else return
        e.preventDefault()
      }}
      className={cn("relative touch-none overflow-hidden rounded-[inherit] outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset", className)}
    >
      <canvas ref={canvas} role="img" aria-label={label} className="absolute inset-0 size-full" />
      {/* The apps' own logos (AppLogos), read once into images for the canvas. */}
      <div ref={logos} aria-hidden className="hidden">
        {/* Every app Connections offers (#211 added six), from the same list. */}
        {APPS.map((a) => (
          <span key={a.toolkit} data-wrap={a.toolkit}>
            {a.logo}
          </span>
        ))}
      </div>
      <button
        type="button"
        onClick={() => {
          focus.current = null
          view.current.auto = true
          // Glide back to the frame even when nothing moves (Ancung, 11 Nov: Fit did nothing on a still graph).
          fitting.current = true
        }}
        className="absolute right-2 bottom-2 rounded-full bg-surface/90 px-2.5 py-1 text-xs text-muted-foreground shadow-xs outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus"
      >
        Fit
      </button>
    </div>
  )
}

/** Typing in a field: Space is a space there, not a pan. */
function isTyping(t: EventTarget | null): boolean {
  return t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
}
