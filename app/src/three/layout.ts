import { seatOrder } from "../ui/tableContract"
import type { RoomView } from "../../shared/types"

/**
 * Pure layout maths for the 3D table. No three.js import, so the HUD can use it cheaply.
 *
 * World units: a card is 1 wide and 1.5 tall. The table surface is y = 0, +x is right,
 * -z is away from the viewer. The camera only pitches and zooms, so projection is closed form.
 */
export const CARD_H = 1.5
export const PITCH = (54 * Math.PI) / 180
export const PILE_X = 0.62
export const DECK_X = -0.72
/** Height of a seat fan's centre above the table, in card widths of that fan. */
export const SEAT_LIFT = 0.62
const SIN = Math.sin(PITCH)
const COS = Math.cos(PITCH)

/** `side` keeps the hand and the players clear of a notch or rounded corners on both sides. */
export type Insets = { top: number; bottom: number; side?: number }
/** Size of a name plate on a phone; keep in step with `.players.plates` in game.css. */
export const PLATE_H = 56
const PLATE_W = 52
/** A phone on its side: the HUD is one bar at the top, and players sit beside the pile. */
export const isShort = (W: number, H: number): boolean => H < 520 && W >= H
/** Whether everybody's fan of cards has room. If not, players are plates with a card count. */
export const fansFit = (W: number, H: number, opponents: number): boolean =>
	isShort(W, H) ? opponents <= 4 : W >= 700 || (H >= 700 && W / Math.max(1, opponents) >= 90)
export type HandSlot = { x: number; y: number; w: number; rot: number; row: number }
export type HandLayout = { slots: HandSlot[]; cardW: number; top: number; height: number }
/** Centre, top edge and width in pixels. */
export type Plate = { x: number; y: number; width: number }
export type SeatSpot = { x: number; z: number; scale: number; yaw: number }
/** How the camera frames the table: focal length in px, distance, and the pixel where (0,0,0) lands. */
export type Framing = { width: number; height: number; focal: number; dist: number; cx: number; cy: number }
export type TableLayout = {
	framing: Framing
	/** Framing with a normal sized hand. Worlds compose their scenery against this so it stays put. */
	home: Framing
	insets: Insets
	hand: HandLayout
	seats: SeatSpot[]
	/** False when players are shown as name plates only. */
	fans: boolean
	/** Name plates in pixels, where the layout sets them: always beside the pile and without fans. Otherwise they follow the fans. */
	plates: Plate[] | null
	/** Half sizes and centre of the table top, stable while the hand changes. */
	table: { rx: number; rz: number; cz: number }
}

export const project = (f: Framing, x: number, y: number, z: number): { x: number; y: number; depth: number } => {
	const ry = y - f.dist * SIN
	const rz = z - f.dist * COS
	const depth = -ry * SIN - rz * COS
	return { x: f.cx + (f.focal * x) / depth, y: f.cy - (f.focal * (ry * COS - rz * SIN)) / depth, depth }
}

/** Point on the table surface under a pixel. */
export const unproject = (f: Framing, sx: number, sy: number): { x: number; z: number } => {
	const u = (f.cy - sy) / f.focal
	const dy = u * COS - SIN
	const dz = -u * SIN - COS
	const t = (f.dist * SIN) / Math.max(0.05, -dy)
	return { x: ((sx - f.cx) / f.focal) * t, z: f.dist * COS + dz * t }
}

/**
 * Picks rows, overlap and size so the most legible word on each card is as large as possible:
 * the big centre word when cards barely overlap, else the corner word.
 */
export const layoutHand = (n: number, W: number, H: number, insets: Insets, maxHeight = Infinity): HandLayout => {
	const avail = H - insets.top - insets.bottom
	const short = isShort(W, H)
	const floor = H - insets.bottom - 10
	const pad = Math.max(12, W * (short ? 0.015 : 0.03), (insets.side ?? 0) + 6)
	const aw = Math.min(W - pad * 2, 1080)
	const budget = Math.min(maxHeight, avail * (short ? (n > 10 ? 0.55 : 0.5) : n > 14 ? 0.47 : 0.4))
	const maxW = Math.min(158, W * 0.34)
	let best = { score: -1, w: 40, s: 1, ro: 0.7, rows: 1, per: 1 }
	for (let rows = 1; rows <= Math.min(6, Math.max(1, n)); rows++) {
		const per = Math.ceil(n / rows)
		for (const s of [1.03, 0.94, 0.76]) for (const ro of rows === 1 ? [0.7] : [0.7, 0.42, 0.28]) {
			const w = Math.min(maxW, aw / (1 + Math.max(0, per - 1) * s), budget / (CARD_H * (1 + (rows - 1) * ro)))
			const centre = s >= 0.94 && ro >= 0.7
			const score = w * (centre ? 0.3 : 0.17) - rows * 0.35 + s * 0.2
			if (score > best.score) best = { score, w, s, ro, rows, per }
		}
	}
	const { w, rows, per, ro } = best
	const s = per > 1 ? Math.min(1.05, Math.max(best.s, (aw / w - 1) / (per - 1))) : 1
	const h = w * CARD_H
	const slots: HandSlot[] = []
	const small = Math.floor(n / rows)
	const extra = n - small * rows
	for (let row = 0; row < rows; row++) {
		// Fuller rows go to the front, so the fan is widest near the viewer.
		const count = small + (row >= rows - extra ? 1 : 0)
		const cy = floor - h / 2 - (rows - 1 - row) * h * ro
		for (let i = 0; i < count; i++) {
			const k = i - (count - 1) / 2
			const u = per > 1 ? k / ((per - 1) / 2) : 0
			slots.push({ x: W / 2 + k * s * w, y: cy + u * u * h * 0.035, w, rot: -u * 0.045, row })
		}
	}
	const height = n ? h * (1 + (rows - 1) * ro) : 0
	return { slots, cardW: w, top: floor - height, height }
}

type Frame = { framing: Framing; seatPx: number; top: number }

const frameUnder = (W: number, H: number, insets: Insets, handTop: number, opponents: number, plateRows: number, maxPx = Infinity): Frame => {
	const short = isShort(W, H)
	const top = insets.top + (short ? 2 : 6) + plateRows * PLATE_H
	const bottom = handTop - (short ? 16 : 26)
	const Rh = Math.max(90, bottom - top)
	const fans = fansFit(W, H, opponents)
	const seatPx = short
		? Math.max(34, Math.min(62, Rh * 0.42))
		: Math.max(30, Math.min(84, Rh * 0.24, (W * 0.82) / Math.max(3.4, opponents * 0.82)))
	/** Height kept free above the pile. */
	const above = short || !fans ? 0 : seatPx
	const pileH = 1.62 * SIN
	// Beside the pile there must be room for the plates of half the players.
	const beside = short ? (W / 2 - (insets.side ?? 0) - 6 - Math.ceil(opponents / 2) * (fans ? 66 : PLATE_W)) / 1.42 : Infinity
	const px = Math.max(48, Math.min(W * 0.3, 178, maxPx, beside, (Rh - (short ? 8 : above)) / pileH))
	const focal = Math.max(H * 0.85, W * 0.6)
	const slack = Rh - above - px * pileH
	const cy = bottom - (px * pileH) / 2 - Math.max(0, slack * 0.4)
	return { framing: { width: W, height: H, focal, dist: focal / px, cx: W / 2, cy }, seatPx, top }
}

const frameFor = (W: number, H: number, insets: Insets, handTop: number, opponents: number, plateRows: number): Frame => {
	if (plateRows < 2) return frameUnder(W, H, insets, handTop, opponents, plateRows)
	// The second row is only at the edges: on a low screen the pile is larger between those two than under them.
	const under = frameUnder(W, H, insets, handTop, opponents, 2), between = frameUnder(W, H, insets, handTop, opponents, 1, (W / 2 - 66) / 1.42)
	return between.framing.dist < under.framing.dist ? between : under
}

/** Plates in rows above the pile, in turn order from left to right; in a second row only at the two edges. */
const platesAbove = (n: number, W: number, top: number): { plates: Plate[]; rows: number } => {
	const fit = Math.floor((W - 8) / 62)
	const two = n > fit, across = two ? n - 2 : n
	const step = (W - 8) / Math.max(across, 3)
	const width = Math.min(96, step - 4)
	const plates = Array.from({ length: n }, (_, i): Plate => {
		if (two && (i === 0 || i === n - 1)) return { x: i ? W - 4 - step / 2 : 4 + step / 2, y: top + PLATE_H, width }
		return { x: W / 2 + (i - (two ? 1 : 0) - (across - 1) / 2) * step, y: top, width }
	})
	return { plates, rows: two ? 2 : 1 }
}

/** Plates in one line, half the players on each side of the pile: turn order still reads left to right. */
const platesBeside = (n: number, W: number, side: number, px: number, y: number): Plate[] => {
	const left = Math.ceil(n / 2)
	const edge = side + 6, inner = W / 2 - px * 1.42
	return Array.from({ length: n }, (_, i): Plate => {
		const count = i < left ? left : n - left, k = i < left ? i : n - 1 - i
		const step = Math.min(96, (inner - edge) / count)
		// Sit close to the table rather than at the far edge of a wide screen.
		const x = inner - (count - k - 0.5) * step
		return { x: i < left ? x : W - x, y, width: Math.min(92, step - 3) }
	})
}

export const computeLayout = (
	W: number, H: number, insets: Insets, handCount: number, opponents: number,
): TableLayout => {
	const short = isShort(W, H), fans = fansFit(W, H, opponents)
	const above = !short && !fans ? platesAbove(opponents, W, insets.top) : null
	const rows = above?.rows ?? 0
	const nominal = layoutHand(7, W, H, insets)
	// Small hands never stand taller than a normal one, so playing cards does not move the camera.
	const hand = layoutHand(handCount, W, H, insets, handCount < 7 ? nominal.height : undefined)
	const base = frameFor(W, H, insets, nominal.top, opponents, rows)
	const f = base.framing
	const px = f.focal / f.dist
	// Seats run clockwise along an arch: left side, over the top, right side.
	const yTop = base.top + base.seatPx * (above ? -0.3 : 0.62)
	// On narrow screens there is no room beside the deck and pile, so the sides stay above them.
	const beside = W / 2 - base.seatPx * 1.15 > px * 1.35
	const ySide = Math.max(yTop + 12, f.cy - (beside ? px * 0.1 : px * 0.62 + base.seatPx * 0.45))
	const rx = Math.min(W / 2 - base.seatPx * 0.62 - 4, Math.max(px * 2.7, (ySide - yTop) * 2.1))
	/** A seat whose fan is centred on a pixel. */
	const seatAt = (g: Framing, sx: number, sy: number, size: number, yaw: number): SeatSpot => {
		const p = unproject(g, sx, sy + size * 0.4)
		return { x: p.x, z: p.z, scale: (size * project(g, p.x, 0, p.z).depth) / g.focal / 2.3, yaw }
	}
	const arch: SeatSpot[] = []
	for (let i = 0; i < opponents; i++) {
		const a = Math.PI * (1 - (i + 0.5) / opponents)
		let c = Math.cos(a)
		// Too little height for anyone behind the pile: everybody moves to the two sides.
		if (short) c = (c > 0.01 ? 1 : -1) * (opponents < 3 ? 0.8 : 0.58 + 0.42 * Math.abs(c))
		arch.push(seatAt(f, f.cx + Math.sign(c) * Math.abs(c) ** 0.72 * rx, ySide - Math.sin(a) ** 0.72 * (ySide - yTop), base.seatPx, -c * 0.35))
	}
	// Players sit just outside the edge, so the world shows behind their cards.
	const far = Math.min(-1.95, unproject(f, f.cx, yTop + base.seatPx * 0.5).z)
	const near = Math.max(3.4, unproject(f, f.cx, Math.min(H + 40, f.cy + f.focal * 0.75)).z)
	const rz = (near - far) / 2, cz = (near + far) / 2
	const side = Math.max(2.9, ...arch.map(s => {
		const t = Math.min(0.94, Math.abs(s.z - cz) / rz)
		return Math.min(Math.abs(s.x) * 1.35, Math.abs(s.x) / Math.sqrt(1 - t * t))
	}))
	const table = { rx: side, rz, cz }
	// More rows in the hand: zoom the same scene out instead of moving anything on the table.
	let framing = f
	if (hand.top < nominal.top - 1) {
		framing = frameFor(W, H, insets, hand.top, opponents, rows).framing
		const pileTop = (g: Framing) => project(g, 0, 0.3, -CARD_H / 2).y - 4
		const highest = (g: Framing) => Math.min(pileTop(g), ...(short ? [] : arch.map(s => project(g, s.x, (SEAT_LIFT + 0.85) * s.scale, s.z).y)))
		for (let i = 0; i < 14 && !above && highest(framing) < insets.top; i++) framing = { ...framing, dist: framing.dist * 1.04, cy: framing.cy + 2 }
	}
	const plates = above?.plates ?? (short ? platesBeside(opponents, W, insets.side ?? 0, px, insets.top + 2) : null)
	// Plates have a fixed size, so their seats stay put on the screen while the camera zooms.
	const seats = plates
		? plates.map(p => {
			const size = fans ? Math.min(base.seatPx, p.width) : 40
			return seatAt(framing, p.x, p.y + (fans ? PLATE_H - 2 + size * 0.24 : PLATE_H * 0.4), size, (Math.sign(p.x - W / 2)) * -0.2)
		})
		: arch
	return { framing, home: f, hand, seats, fans, plates, table, insets }
}

/** Everybody shown around the far side: all but you, or everybody when you are only watching. */
export const opponentsOf = (view: RoomView): RoomView["players"] => {
	const order = seatOrder(view)
	return view.you && order[0]?.id === view.you ? order.slice(1) : order
}

export type Rect = { left: number; top: number; right: number; bottom: number }

/** Moves the side of `r` that overlaps `other` least, by half the overlap. */
const giveWay = (r: Rect, other: Rect): void => {
	const cuts = [other.right - r.left, r.right - other.left, other.bottom - r.top, r.bottom - other.top]
	const least = Math.min(...cuts)
	if (least <= 0) return
	const side = cuts.indexOf(least), by = least / 2
	if (side === 0) r.left += by
	else if (side === 1) r.right -= by
	else if (side === 2) r.top += by
	else r.bottom -= by
}

/** Turns areas that may overlap into tap targets: off the draw pile, and overlaps between neighbours shared out. */
export const tapAreas = (areas: Rect[], plateHeight: number, view: RoomView, width: number, height: number, insets: Insets): Rect[] => {
	const { framing } = computeLayout(width, height, insets, view.hand.length, opponentsOf(view).length)
	const at = project(framing, DECK_X, 0.1, 0), px = framing.focal / at.depth
	// Same reach as `overDeck` in stage.ts.
	const deck = { left: at.x - px * 0.62 - 8, right: at.x + px * 0.62 + 8, top: at.y - px * 0.72 - 10, bottom: at.y + px * 0.72 + 10 }
	const out = areas.map(a => ({ ...a }))
	for (const [i, a] of out.entries()) {
		// The deck keeps its own taps; only the name plate, which is drawn over everything, may reach into it.
		if (a.left < deck.right && a.right > deck.left && a.top < deck.bottom) a.bottom = Math.min(a.bottom, Math.max(deck.top, a.top + plateHeight))
		for (const b of out.slice(i + 1)) {
			const was = { ...a }
			giveWay(a, b)
			giveWay(b, was)
		}
	}
	return out
}

export type SeatScreen = {
	playerId: string
	/** Centre of the fan of cards, CSS pixels relative to the canvas. */
	x: number
	y: number
	/** Half extents of the fan. A name plate fits centred just below y + halfHeight. */
	halfWidth: number
	halfHeight: number
	/** Fixed place for the name plate; without it, the plate follows the fan. */
	plate?: Plate
}

/** Where each player's cards appear on screen, for HUD alignment. You are at the top edge of your hand. */
export const seatScreenPositions = (view: RoomView, width: number, height: number, insets: Insets): SeatScreen[] => {
	const others = opponentsOf(view)
	const l = computeLayout(width, height, insets, view.hand.length, others.length)
	const out: SeatScreen[] = others.map((p, i) => {
		const s = l.seats[i]!
		const at = project(l.framing, s.x, SEAT_LIFT * s.scale, s.z)
		const px = (l.framing.focal / at.depth) * s.scale
		return { playerId: p.id, x: at.x, y: at.y, halfWidth: px * 0.98, halfHeight: px * 0.85, ...(l.plates ? { plate: l.plates[i]! } : {}) }
	})
	if (view.you) out.push({ playerId: view.you, x: width / 2, y: l.hand.top, halfWidth: width / 2, halfHeight: 0 })
	return out
}
