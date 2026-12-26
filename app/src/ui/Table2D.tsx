import { useEffect, useLayoutEffect, useRef, useState } from "react"
import type { Card, HandCard } from "../../shared/types"
import { playSound } from "../audio"
import { useRoom } from "../net/store"
import { CardImage } from "./cardImage"
import { fly, makeSprite, type Box } from "./flight"
import type { TableProps } from "./tableContract"

const RATIO = 1.5
const MIN_W = 54
const MAX_W = 150
/** Horizontal step in card widths: cards never overlap sideways, so no word is ever covered. */
const STEP = 1.08
/** Vertical step in card heights: the next row covers only what is below the word. */
const ROW = 0.8

type Layout = { w: number; rows: number; cols: number; scroll: boolean; width: number; height: number }

export const handLayout = (n: number, width: number, maxHeight: number): Layout => {
	const room = width - 16
	const heightFor = (rows: number) => maxHeight / (RATIO * (1 + (rows - 1) * ROW))
	let best = { w: 0, rows: 1, cols: Math.max(1, n) }
	for (let rows = 1; rows <= 3; rows++) {
		const cols = Math.max(1, Math.ceil(n / rows))
		const w = Math.min(MAX_W, room / (1 + (cols - 1) * STEP), heightFor(rows))
		// An extra row has to buy a clearly bigger card.
		if (w > best.w * 1.08) best = { w, rows, cols }
	}
	const scroll = best.w < Math.min(MIN_W, heightFor(1))
	if (scroll) {
		const rows = heightFor(2) >= MIN_W ? 2 : 1
		best = { w: Math.min(84, Math.max(48, heightFor(rows))), rows, cols: Math.ceil(n / rows) }
	}
	const w = Math.floor(best.w)
	return {
		...best, w, scroll,
		width: scroll ? Math.max(width, 24 + w * (1 + (best.cols - 1) * STEP)) : width,
		height: w * RATIO * (1 + (best.rows - 1) * ROW),
	}
}

const slot = (i: number, n: number, l: Layout) => {
	const row = Math.floor(i / l.cols)
	const inRow = Math.min(l.cols, n - row * l.cols)
	const col = i - row * l.cols
	const step = l.w * STEP
	const off = col - (inRow - 1) / 2
	const fan = l.rows === 1 && !l.scroll && inRow > 2
	return {
		x: l.width / 2 + off * step - l.w / 2,
		y: row * l.w * RATIO * ROW + (fan ? (off * off * 26) / (inRow * inRow) : 0),
		r: fan ? off * Math.min(3, 18 / inRow) : 0,
	}
}

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)
const tilt = (id: string) => (Math.abs(hash(id)) % 17) - 8

/** Table coordinates to viewport coordinates, which the flight overlay uses. */
const onScreen = (el: Element | null, box: Box): Box => {
	const r = el?.closest(".table2d")?.getBoundingClientRect()
	return { x: box.x + (r?.left ?? 0), y: box.y + (r?.top ?? 0), w: box.w }
}

export const Table2D = ({ view, subscribe, selected, onTapCard, onThrowCard, onDraw, pendingPlay, reducedMotion, insets }: TableProps) => {
	const root = useRef<HTMLDivElement>(null)
	const hand = useRef<HTMLDivElement>(null)
	const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight })

	useLayoutEffect(() => {
		const el = root.current!
		const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight })
		measure()
		const ro = new ResizeObserver(measure)
		ro.observe(el)
		return () => ro.disconnect()
	}, [])

	const hidden = new Set(pendingPlay?.cards.map(c => c.id))
	const cards = view.hand.filter(c => !hidden.has(c.id))
	const region = Math.max(200, size.h - insets.top - insets.bottom)
	const watching = view.you === null
	// Short landscape screens give up some hand height so the pile stays readable.
	const share = region >= 320 ? 0.58 : size.w > size.h ? 0.45 : 0.56
	const l = handLayout(cards.length, size.w, region * share)
	const handSpace = watching ? 0 : l.height + 30
	const handTop = size.h - insets.bottom - handSpace

	// The draw pile and discard pile share what is left above the hand.
	const space = handTop - insets.top
	// Six or more opponents also sit down the two sides of the table.
	const sideRoom = view.players.length - (view.you ? 1 : 0) > 5 && size.w < 600 ? 150 : 16
	const pw = Math.round(Math.max(44, Math.min(170, (size.w - sideRoom) / 2.3, (space - 16) / RATIO)))
	const py = insets.top + Math.max(0, (space - pw * RATIO) / 2)
	const deck: Box = { x: size.w / 2 - pw * 1.1, y: py, w: pw }
	const pile: Box = { x: size.w / 2 + pw * 0.1, y: py, w: pw }

	const mine = view.status === "playing" && view.you !== null && view.currentPlayerId === view.you
	const lead = view.hand.find(c => c.id === selected[0])

	const top: Card[] = view.discard.slice(0, 4).reverse()
	if (pendingPlay) {
		for (const c of pendingPlay.cards) {
			top.push(c.color === "black" && pendingPlay.color ? { ...c, chosenColor: pendingPlay.color } : c)
		}
	}
	const seen = new Set<string>()
	const pileCards = top.reverse().filter(c => !seen.has(c.id) && seen.add(c.id)).reverse()

	/** Where each card was last drawn, so it can fly from there. */
	const origins = useRef(new Map<string, Box>())
	const [flyers, setFlyers] = useState<{ id: number; to: Box; i: number }[]>([])
	const [shuffling, setShuffling] = useState(0)

	const seatBox = (playerId: string): Box => {
		const el = document.querySelector(`[data-seat="${CSS.escape(playerId)}"]`)
		const base = root.current!.getBoundingClientRect()
		if (!el) return { x: size.w / 2, y: size.h, w: pw * 0.6 }
		const r = el.getBoundingClientRect()
		return { x: r.left - base.left + r.width / 2 - pw * 0.2, y: r.top - base.top, w: pw * 0.4 }
	}

	const latest = useRef({ seatBox, deck })
	latest.current = { seatBox, deck }

	useEffect(() => {
		let n = 0
		return subscribe((events, next) => {
			for (const e of events) {
				if (e.type === "played" && e.playerId !== next.you) {
					for (const c of e.cards) origins.current.set(c.id, latest.current.seatBox(e.playerId))
				} else if (e.type === "drew" && e.playerId !== next.you) {
					const to = latest.current.seatBox(e.playerId)
					const added = Array.from({ length: Math.min(e.count, 6) }, (_, i) => ({ id: ++n + Date.now(), to, i }))
					setFlyers(f => [...f, ...added])
					playSound("draw")
				} else if (e.type === "reshuffled" || e.type === "game_started") {
					playSound("shuffle")
					setShuffling(s => s + 1)
				}
			}
		})
	}, [subscribe])

	// Which way a long hand can still be scrolled, so there is a big arrow to press.
	const [more, setMore] = useState({ left: false, right: false })
	const checkMore = () => {
		const el = hand.current
		const next = {
			left: !!el && l.scroll && el.scrollLeft > 4,
			right: !!el && l.scroll && el.scrollLeft < el.scrollWidth - el.clientWidth - 4,
		}
		setMore(m => (m.left === next.left && m.right === next.right ? m : next))
	}
	useLayoutEffect(checkMore)
	const page = (way: 1 | -1) => hand.current?.scrollBy({ left: way * size.w * 0.7, behavior: reducedMotion ? "auto" : "smooth" })

	// --- drag and flick ---
	type Press = {
		id: number; card: HandCard; button: HTMLButtonElement
		sx: number; sy: number; ox: number; oy: number; x: number; y: number
		trail: { x: number; y: number; t: number }[]
		sprite: ReturnType<typeof makeSprite> | null
		frame: number
	}
	const press = useRef<Press | null>(null)
	const [dragging, setDragging] = useState<string | null>(null)
	const swallowClick = useRef(false)
	const returning = useRef<(() => void) | null>(null)

	const local = (e: { clientX: number; clientY: number }) => {
		const r = root.current!.getBoundingClientRect()
		return { x: e.clientX - r.left, y: e.clientY - r.top }
	}

	/** Ends a press without playing: the card goes back where it was. Safe to call at any time. */
	const release = (glide: boolean) => {
		const s = press.current
		if (!s) return
		press.current = null
		cancelAnimationFrame(s.frame)
		if (!s.sprite) return
		swallowClick.current = true
		const canvas = s.sprite.el.querySelector("canvas")!
		s.sprite.remove()
		setDragging(null)
		if (glide && !reducedMotion && s.button.isConnected) {
			const home = { x: s.sx - s.ox, y: s.sy - s.oy, w: l.w }
			returning.current = fly(canvas, {
				from: onScreen(root.current, { x: s.x - s.ox, y: s.y - s.oy, w: l.w }), to: onScreen(root.current, home),
				fromRotate: 3, duration: 200, hide: s.button,
			})
		}
	}

	const down = (card: HandCard, usable: boolean) => (e: React.PointerEvent<HTMLButtonElement>) => {
		swallowClick.current = false
		if (!usable || e.button > 0) return
		release(false)
		returning.current?.()
		const p = local(e)
		const r = e.currentTarget.getBoundingClientRect()
		const b = root.current!.getBoundingClientRect()
		press.current = {
			id: e.pointerId, card, button: e.currentTarget, sx: p.x, sy: p.y, x: p.x, y: p.y,
			ox: p.x - (r.left + r.width / 2 - b.left) + l.w / 2, oy: p.y - (r.top + r.height / 2 - b.top) + (l.w * RATIO) / 2,
			trail: [{ ...p, t: e.timeStamp }], sprite: null, frame: 0,
		}
	}

	const move = (e: PointerEvent) => {
		const s = press.current
		if (!s || s.id !== e.pointerId) return
		const p = local(e)
		s.x = p.x
		s.y = p.y
		if (!s.sprite) {
			const dx = p.x - s.sx, dy = p.y - s.sy
			if (Math.hypot(dx, dy) < 12 || (l.scroll && Math.abs(dx) > Math.abs(dy))) return
			s.sprite = makeSprite(s.button.querySelector("canvas")!, l.w)
			s.sprite.place(onScreen(root.current, { x: p.x - s.ox, y: p.y - s.oy, w: l.w }), 3)
			// Capture on the table itself: the card's button is hidden while it is away.
			try { root.current!.setPointerCapture(e.pointerId) } catch { /* the pointer already ended */ }
			setDragging(s.card.id)
		}
		s.trail = [...s.trail.filter(q => e.timeStamp - q.t < 100), { ...p, t: e.timeStamp }]
		// One write per frame, however often the pointer reports.
		s.frame ||= requestAnimationFrame(() => {
			s.frame = 0
			if (press.current === s) s.sprite!.place(onScreen(root.current, { x: s.x - s.ox, y: s.y - s.oy, w: l.w }), 3)
		})
	}

	const up = (e: PointerEvent) => {
		const s = press.current
		if (!s || s.id !== e.pointerId) return
		if (!s.sprite) {
			press.current = null
			return
		}
		const p = local(e)
		s.x = p.x
		s.y = p.y
		const first = s.trail[0]
		const dt = Math.max(16, e.timeStamp - first.t)
		const vx = (p.x - first.x) / dt, vy = (p.y - first.y) / dt
		const onPile = Math.hypot(p.x - (pile.x + pw / 2), p.y - (pile.y + (pw * RATIO) / 2)) < pw * 1.3
		const flicked = vy < -0.5 && p.y < s.sy - 30
		if (e.type !== "pointerup" || !(onPile || flicked)) return release(true)
		origins.current.set(s.card.id, { x: p.x - s.ox, y: p.y - s.oy, w: l.w })
		release(false)
		const clamp = (v: number) => Math.max(-1, Math.min(1, v))
		onThrowCard(s.card.id, { vx: clamp(vx / 2), vy: clamp(vy / 2), spin: clamp(vx) })
	}

	const handlers = useRef({ move, up, release })
	handlers.current = { move, up, release }
	useEffect(() => {
		const onMove = (e: PointerEvent) => handlers.current.move(e)
		const onUp = (e: PointerEvent) => handlers.current.up(e)
		// Only the table's own capture matters; a touch moving capture off the button bubbles here too.
		const onLost = (e: PointerEvent) => {
			if (e.target === root.current && press.current?.id === e.pointerId) handlers.current.release(true)
		}
		const abort = () => handlers.current.release(false)
		const table = root.current!
		addEventListener("pointermove", onMove)
		addEventListener("pointerup", onUp)
		addEventListener("pointercancel", onUp)
		addEventListener("blur", abort)
		document.addEventListener("visibilitychange", abort)
		table.addEventListener("lostpointercapture", onLost)
		const unsubscribe = useRoom.subscribe(state => { if (state.connection !== "open") abort() })
		return () => {
			removeEventListener("pointermove", onMove)
			removeEventListener("pointerup", onUp)
			removeEventListener("pointercancel", onUp)
			removeEventListener("blur", abort)
			document.removeEventListener("visibilitychange", abort)
			table.removeEventListener("lostpointercapture", onLost)
			unsubscribe()
			abort()
			returning.current?.()
		}
	}, [])

	// The turn timed out, or the card left the hand, while it was being held.
	useEffect(() => {
		const held = press.current
		if (held && (!mine || !cards.some(c => c.id === held.card.id))) handlers.current.release(false)
	})

	// New cards in the hand arrive from the draw pile.
	const known = useRef(new Set<string>())
	const elements = useRef(new Map<string, HTMLElement>())
	const ids = cards.map(c => c.id).join()
	useLayoutEffect(() => {
		const fresh = cards.filter(c => !known.current.has(c.id))
		known.current = new Set(view.hand.map(c => c.id))
		if (!fresh.length || !hand.current) return
		const dealing = fresh.length >= 5
		const sound = dealing ? "deal" : "draw"
		const cancels: (() => void)[] = []
		const timers = fresh.map((c, i) => {
			const delay = reducedMotion ? 0 : i * (dealing ? 90 : 160)
			const el = elements.current.get(c.id)
			const canvas = el?.querySelector("canvas")
			const inner = hand.current!.firstElementChild!.getBoundingClientRect()
			if (canvas && !reducedMotion) {
				const at = slot(cards.indexOf(c), cards.length, l)
				cancels.push(fly(canvas, {
					from: onScreen(root.current, deck), to: { x: inner.left + at.x, y: inner.top + at.y, w: l.w },
					toRotate: at.r, duration: 340, delay, hide: el,
				}))
			}
			return setTimeout(() => playSound(sound), delay)
		})
		return () => {
			timers.forEach(clearTimeout)
			cancels.forEach(cancel => cancel())
		}
	}, [ids]) // eslint-disable-line react-hooks/exhaustive-deps

	// Remember where hand cards are, for the flight to the pile.
	useLayoutEffect(() => {
		const scroll = hand.current?.scrollLeft ?? 0
		cards.forEach((c, i) => {
			const at = slot(i, cards.length, l)
			origins.current.set(c.id, { x: at.x - scroll, y: handTop + 14 + at.y, w: l.w })
		})
	})

	return (
		<div ref={root} className="table2d">
			<div className="mat" style={{ top: insets.top, bottom: insets.bottom }} aria-hidden="true" />

			{view.activeColor && (
				<div className={`halo c-${view.activeColor}`} style={{ left: pile.x - 10, top: pile.y - 10, width: pw + 20, height: pw * RATIO + 20 }} aria-hidden="true" />
			)}

			<button
				className={`deck ${view.canDraw ? "can-draw" : ""}`} style={{ left: deck.x, top: deck.y, width: pw, height: pw * RATIO }}
				onClick={onDraw} disabled={!view.canDraw} tabIndex={-1} aria-hidden="true"
			>
				<span key={shuffling} className={shuffling ? "shuffle" : ""}>
					<CardImage card={null} width={pw} />
				</span>
				{view.canDraw && <span className="deck-label">Draw</span>}
			</button>

			<div className="pile" style={{ left: pile.x, top: pile.y, width: pw, height: pw * RATIO }} aria-hidden="true">
				{pileCards.length === 0 && <span className="pile-empty">Play here</span>}
				{pileCards.map((c, i) => (
					<PileCard
						goldBorder={view.goldBorder}
						key={c.id} card={c} width={pw} top={i === pileCards.length - 1} still={reducedMotion}
						from={() => origins.current.get(c.id)} to={pile}
					/>
				))}
			</div>

			{!watching && (
				<div
					ref={hand} className={`hand ${l.scroll ? "scrolls" : ""}`}
					style={{ top: handTop, height: l.height + 30 }} aria-hidden="true" onScroll={checkMore}
				>
					<div className="hand-inner" style={{ width: l.width, height: l.height }}>
						{cards.map((card, i) => {
							const at = slot(i, cards.length, l)
							const usable = mine && (card.playable || card.type === lead?.type)
							const order = selected.indexOf(card.id)
							const state = order >= 0 ? "picked" : usable ? "usable" : mine ? "dim" : ""
							return (
								<button
									key={card.id} tabIndex={-1} data-card={card.id}
									ref={el => { if (el) elements.current.set(card.id, el); else elements.current.delete(card.id) }}
									className={`hand-card ${state} ${dragging === card.id ? "lifted" : ""}`}
									style={{
										width: l.w, height: l.w * RATIO, zIndex: i + 1,
										transform: `translate(${at.x}px, ${at.y - (state === "picked" ? 16 : state === "usable" ? 8 : 0)}px) rotate(${at.r}deg)`,
									}}
									onPointerDown={down(card, usable)}
									onClick={() => {
										if (swallowClick.current) swallowClick.current = false
										else onTapCard(card.id)
									}}
								>
									<span className="card-face"><CardImage card={card} width={l.w} goldBorder={view.goldBorder} /></span>
									{order >= 0 && <span className="order">{order + 1}</span>}
								</button>
							)
						})}
					</div>
				</div>
			)}

			{!watching && (["left", "right"] as const).map(side => more[side] && (
				<button
					key={side} className={`more ${side}`} style={{ top: handTop - 40 }} tabIndex={-1} aria-hidden="true"
					onClick={() => page(side === "left" ? -1 : 1)}
				>{side === "left" ? "◀" : "▶"}</button>
			))}

			{flyers.map(f => (
				<Flyer key={f.id} table={root} from={deck} to={f.to} delay={f.i * 130} still={reducedMotion} done={() => setFlyers(all => all.filter(x => x.id !== f.id))} />
			))}
		</div>
	)
}

const PileCard = ({ card, width, goldBorder, top, still, from, to }: {
	card: Card; width: number; goldBorder: boolean; top: boolean; still: boolean; from: () => Box | undefined; to: Box
}) => {
	const ref = useRef<HTMLSpanElement>(null)
	const angle = tilt(card.id)
	useLayoutEffect(() => {
		const origin = from()
		// No origin: the card was already there when we arrived.
		const canvas = ref.current?.querySelector("canvas")
		if (!origin || !canvas) return
		playSound("throw")
		if (still) {
			playSound("land")
			return
		}
		return fly(canvas, {
			from: onScreen(ref.current, origin), to: onScreen(ref.current, to), fromRotate: angle - 40, toRotate: angle,
			duration: 420, hide: ref.current, done: () => playSound("land"),
		})
	}, []) // eslint-disable-line react-hooks/exhaustive-deps
	return (
		<span ref={ref} className={`pile-card ${top ? "top" : ""}`} style={{ transform: `rotate(${angle}deg)` }}>
			<CardImage card={card} width={width} goldBorder={goldBorder} />
		</span>
	)
}

const Flyer = ({ table, from, to, delay, still, done }: {
	table: React.RefObject<HTMLDivElement | null>; from: Box; to: Box; delay: number; still: boolean; done: () => void
}) => {
	const ref = useRef<HTMLSpanElement>(null)
	useLayoutEffect(() => {
		const canvas = ref.current?.querySelector("canvas")
		if (still || !canvas) return done()
		return fly(canvas, {
			from: onScreen(table.current, from), to: onScreen(table.current, to), toRotate: 20, fade: 0.6, duration: 450, delay, done,
		})
	}, []) // eslint-disable-line react-hooks/exhaustive-deps
	return <span ref={ref} className="flyer" aria-hidden="true"><CardImage card={null} width={from.w} /></span>
}
