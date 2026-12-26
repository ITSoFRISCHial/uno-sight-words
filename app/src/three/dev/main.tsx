import { later, step } from "./clock"
import "@fontsource/andika/700.css"
import "@fontsource/fredoka/600.css"
import { _roots } from "@react-three/fiber"
import { StrictMode, useState } from "react"
import { createRoot } from "react-dom/client"
import { type Card, type CardType, type Color, COLORS, type GameEvent, type HandCard, isWild, type RoomView, type ThrowInfo } from "../../../shared/types"
import type { TableProps } from "../../ui/tableContract"
import { seatScreenPositions } from "../layout"
import Table3D from "../Table3D"

/*
 * Mock game, driven from buttons or from the console through window.dev.
 * Add ?manual=1 to freeze time and move it with `await dev.step(ms)`.
 * URL: ?players=4&hand=7&top=64&bottom=84&panel=0&still=1&watch=1&started=1
 */
const q = new URLSearchParams(location.search)
const num = (k: string, d: number) => Number(q.get(k) ?? d)
const WORDS = (q.get("words") ?? "funny,the,yellow,little,where,play,said,I,three,jump").split(",")
const TYPES: CardType[] = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "block", "reverse", "buy-2", "buy-4", "change-color"]
let serial = 0
const make = (type?: CardType, color?: Color): Card => {
	const t = type ?? (Math.random() < 0.72 ? TYPES[Math.floor(Math.random() * 10)]! : TYPES[10 + Math.floor(Math.random() * 5)]!)
	const id = `c${serial++}`
	if (t === "buy-4" || t === "change-color") return { id, type: t, color: "black" }
	const card: Card = { id, type: t, color: color ?? COLORS[Math.floor(Math.random() * 4)]! }
	if (/^\d$/.test(t)) card.word = WORDS[Number(t)]!
	return card
}
const mark = (c: Card, v: RoomView): HandCard => ({
	...c, playable: v.currentPlayerId === v.you && (!v.discard[0] || isWild(c) || c.color === v.activeColor || c.type === v.discard[0].type),
})

let view: RoomView = {
	code: "DEVV", title: "Dev", isPublic: false, status: "playing", version: 1, you: q.get("watch") ? null : "p0",
	players: Array.from({ length: num("players", 4) }, (_, i) => ({ id: `p${i}`, name: `P${i}`, avatar: "🦊", ready: true, status: "online" as const, cardCount: i ? 5 + (i % 4) : num("hand", 7) })),
	maxPlayers: 8, hand: [], canDraw: false, currentPlayerId: "p0", direction: 1, discard: [], drawCount: 70, activeColor: null, pendingDraw: 0,
	turnEndsAt: null, turnSeconds: 30, serverNow: Date.now(), winnerId: null, words: WORDS, goldBorder: true,
}
if (!q.get("fresh")) {
	view.discard = [make("4", "blue"), make("6", "blue"), make("1", "red"), make("block", "red"), make("2", "red"), make("5", "green")]
	view.activeColor = "blue"
}
if (view.you) {
	const start = [make("0", "blue"), make("2", "red"), make("4", "yellow"), make("reverse", "blue"), make("8", "green"), make("buy-4"), make("1", "red"), make("9", "blue")]
	view.hand = Array.from({ length: num("hand", 7) }, (_, i) => mark(start[i] ?? make(), view))
}

const subs = new Set<(e: GameEvent[], v: RoomView) => void>()
let rerender = () => {}
let pendingPlay: TableProps["pendingPlay"] = null
let selected: string[] = []
let reject = false
const log: string[] = []

const commit = (patch: Partial<RoomView>, events: GameEvent[]) => {
	view = { ...view, ...patch, version: view.version + 1 }
	const me = view.players.find(p => p.id === view.you)
	view.hand = view.hand.map(c => mark(c, view))
	view.canDraw = view.currentPlayerId === view.you && !!view.you && !view.hand.some(c => c.playable)
	view.players = view.players.map(p => p === me ? { ...p, cardCount: view.hand.length } : p)
	for (const s of subs) s(events, view)
	rerender()
}
const countOf = (id: string, d: number) => view.players.map(p => p.id === id ? { ...p, cardCount: Math.max(0, p.cardCount + d) } : p)
const next = (id: string, by = 1) => { const n = view.players.length, i = view.players.findIndex(p => p.id === id); return view.players[(i + by * view.direction + n * 4) % n]!.id }

const played = (id: string, cards: Card[], info?: ThrowInfo, chosen: Color = "green") => {
	const top = cards[cards.length - 1]!
	const done = cards.map(c => isWild(c) ? { ...c, chosenColor: chosen } : c)
	const events: GameEvent[] = [{ type: "played", playerId: id, cards: done, auto: false, ...(info ? { throw: info } : {}) }]
	if (isWild(top)) events.push({ type: "color_chosen", playerId: id, color: chosen })
	let who = next(id)
	const patch: Partial<RoomView> = { discard: [...done].reverse().concat(view.discard).slice(0, 10), activeColor: isWild(top) ? chosen : top.color as Color }
	if (id === view.you) patch.hand = view.hand.filter(c => !cards.some(x => x.id === c.id))
	else patch.players = countOf(id, -cards.length)
	if (top.type === "reverse") { patch.direction = view.direction === 1 ? -1 : 1; events.push({ type: "reversed", direction: patch.direction }); who = next(id, -1) }
	if (top.type === "block") { events.push({ type: "skipped", playerId: who }); who = next(who) }
	if (top.type === "buy-2" || top.type === "buy-4") events.push({ type: "combo", amount: top.type === "buy-2" ? 2 : 4 })
	commit({ ...patch, currentPlayerId: who }, events)
}
const drew = (id: string, n: number, reason: "turn" | "penalty" = "turn") => {
	const cards = Array.from({ length: n }, () => make())
	if (id === view.you) commit({ hand: [...view.hand, ...cards.map(c => mark(c, view))], drawCount: view.drawCount - n }, [{ type: "drew", playerId: id, count: n, cards, reason }])
	else commit({ players: countOf(id, n), drawCount: view.drawCount - n }, [{ type: "drew", playerId: id, count: n, reason }])
}
const send = (cards: Card[], info?: ThrowInfo) => {
	log.push(`send ${cards.map(c => c.id)} ${JSON.stringify(info ?? null)}`)
	pendingPlay = cards.some(isWild) ? { cards, color: "green" } : { cards }
	selected = []
	rerender()
	later(() => {
		const back = reject
		reject = false
		if (!back) played(view.you!, cards, info)
		pendingPlay = null
		rerender()
	}, num("lag", 180))
}

const dev = {
	step,
	/** Resolves once the table has mounted and settled. */
	ready: async () => {
		for (let i = 0; i < 100 && !subs.size; i++) await new Promise(r => setTimeout(r, 60))
		await step(1500)
	},
	/** Renderer counters for the last frame. */
	info: () => {
		const gl = _roots.get(document.querySelector("canvas")!)!.store.getState().gl
		return { calls: gl.info.render.calls, triangles: gl.info.render.triangles, textures: gl.info.memory.textures, geometries: gl.info.memory.geometries, programs: gl.info.programs?.length, dpr: gl.getPixelRatio() }
	},
	/** Frame gaps in ms over `ms` of real time (not in manual mode). */
	fps: (ms: number) => new Promise(done => {
		const gaps: number[] = []
		let last = performance.now()
		const end = last + ms
		const f = (t: number) => { gaps.push(t - last); last = t; if (t < end) requestAnimationFrame(f); else { gaps.sort((a, b) => a - b); done({ frames: gaps.length, fps: Math.round(1000 * gaps.length / ms), p50: gaps[gaps.length >> 1], p95: gaps[Math.floor(gaps.length * 0.95)], max: gaps[gaps.length - 1] }) } }
		requestAnimationFrame(f)
	}),
	/** Drag on the canvas: points in CSS pixels, `ms` real milliseconds between them. */
	drag: async (pts: [number, number][], ms = 16, end: "pointerup" | "pointercancel" | "" = "pointerup") => {
		const el = document.querySelector("canvas")!
		const fire = (type: string, [x, y]: [number, number]) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: "touch", button: 0, clientX: x, clientY: y }))
		fire("pointerdown", pts[0]!)
		for (const p of pts.slice(1)) { await new Promise(r => setTimeout(r, ms)); fire("pointermove", p); await step(16) }
		if (end) fire(end, pts[pts.length - 1]!)
	},
	log, get view() { return view },
	seats: () => seatScreenPositions(view, innerWidth, innerHeight, { top: num("top", 64), bottom: num("bottom", 84) }),
	turn: (id: string) => commit({ currentPlayerId: id }, []),
	deal: () => {
		const n = 7, hand = Array.from({ length: n }, () => make())
		commit({ hand: hand.map(c => mark(c, view)), discard: [], activeColor: null, drawCount: 60, currentPlayerId: "p0", status: "playing", players: view.players.map(p => ({ ...p, cardCount: n })) }, [{ type: "game_started", handSize: n }])
	},
	throwFrom: (id: string, type?: CardType, info?: ThrowInfo) => played(id, [make(type)], info),
	multi: (id: string) => played(id, [make("3", "red"), make("3", "blue"), make("3", "green")]),
	mine: (type?: CardType) => { const c = view.hand.find(c => !type || c.type === type); if (c) send([c]) },
	reject: () => { reject = true; const c = view.hand[0]; if (c) send([c]) },
	draw: (id: string, n = 1) => drew(id, n),
	penalty: (id: string, n: number) => drew(id, n, "penalty"),
	shuffle: () => commit({ discard: view.discard.slice(0, 1), drawCount: 90 }, [{ type: "reshuffled", count: 20 }]),
	uno: (id: string) => commit({}, [{ type: "uno", playerId: id }]),
	win: (id: string) => commit({ winnerId: id, status: "ended" }, [{ type: "won", playerId: id }]),
	hand: (n: number) => commit({ hand: Array.from({ length: n }, (_, i) => mark(view.hand[i] ?? make(), view)) }, []),
	players: (n: number) => commit({ players: Array.from({ length: n }, (_, i) => view.players[i] ?? { id: `p${i}`, name: `P${i}`, avatar: "🐼", ready: true, status: "online", cardCount: 7 }) }, []),
	nothing: () => commit({ currentPlayerId: "p0", activeColor: "blue", discard: [make("3", "blue")], hand: view.hand.filter(c => !isWild(c)).map((c, i) => mark({ ...c, color: "red", type: "7", word: "the", id: `n${i}${serial++}` }, view)) }, []),
}
Object.assign(window, { dev })

const App = () => {
	const [, set] = useState(0)
	rerender = () => set(n => n + 1)
	const top = num("top", 64), bottom = num("bottom", 84)
	const buttons: [string, () => void][] = [
		["deal", dev.deal], ["my turn", () => dev.turn("p0")], ["p1 turn", () => dev.turn("p1")], ["p1 throws", () => dev.throwFrom("p1", "4")], ["p2 throws", () => dev.throwFrom("p2", "8")],
		["p1 ×3", () => dev.multi("p1")], ["wild", () => dev.throwFrom("p1", "change-color")], ["+4", () => dev.throwFrom("p1", "buy-4")], ["reverse", () => dev.throwFrom("p1", "reverse")],
		["skip", () => dev.throwFrom("p1", "block")], ["I draw", () => dev.draw("p0")], ["p1 draws", () => dev.draw("p1")], ["me +4", () => dev.penalty("p0", 4)], ["p2 +4", () => dev.penalty("p2", 4)],
		["reject", dev.reject], ["shuffle", dev.shuffle], ["uno", () => dev.uno("p1")], ["win", () => dev.win("p1")], ["hand 1", () => dev.hand(1)], ["hand 12", () => dev.hand(12)], ["hand 25", () => dev.hand(25)],
		["2p", () => dev.players(2)], ["8p", () => dev.players(8)], ["must draw", dev.nothing],
	]
	return (
		<>
			<Table3D
				view={view} selected={selected} pendingPlay={pendingPlay} worldId={q.get("world") ?? "treehouse"} reducedMotion={!!q.get("still")} insets={{ top, bottom }}
				subscribe={subscribe}
				onTapCard={id => {
					log.push(`tap ${id}`)
					const c = view.hand.find(c => c.id === id)!
					if (q.get("select")) { selected = selected.includes(id) ? selected.filter(s => s !== id) : [...selected, id]; rerender() } else send([c])
				}}
				onThrowCard={(id, info) => { log.push(`throw ${id}`); send([view.hand.find(c => c.id === id)!], info) }}
				onDraw={() => { log.push("draw"); drew("p0", 1) }}
			/>
			{q.get("panel") !== "0" && <div id="panel">{buttons.map(([l, f]) => <button key={l} onClick={f}>{l}</button>)}</div>}
			{q.get("insets") && <><div className="inset" style={{ top: 0, height: top }} /><div className="inset" style={{ bottom: 0, height: bottom }} /></>}
		</>
	)
}
const subscribe: TableProps["subscribe"] = fn => { subs.add(fn); return () => subs.delete(fn) }
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>)
