import { Color, Euler, Group, InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Quaternion, ShaderMaterial, Texture, Vector3 } from "three"
import type { Card, Color as GameColor, GameEvent, RoomView, ThrowInfo } from "../../shared/types"
import { haptic, playSound, type SoundName } from "../audio"
import { CARD_COLORS } from "../cards/paintCard"
import type { TableProps } from "../ui/tableContract"
import { CARD_T, createCardGeometry, createCardMaterial, FaceCache, type CardLight, type SharedUniforms, SoftQuads } from "./cardGraphics"
import { createDirectionRing, createShockRing, createSkipSign, createSweep, disposeGroup, Particles } from "./effects"
import {
	CARD_H, computeLayout, DECK_X, type Framing, type HandSlot, opponentsOf, PILE_X, PITCH, project, SEAT_LIFT, type TableLayout,
} from "./layout"

/*
 * Everything that moves on the table. React mounts it once and feeds it props; it never
 * causes a render. `apply` works out where each card belongs from the view alone; events
 * only decide how a card gets there, so a missed event just means a plainer entrance.
 */

type Pose = { pos: Vector3; quat: Quaternion; scale: number }
type Flight = {
	t: number
	dur: number
	from: Pose | null
	to: (out: Pose) => void
	/** Release velocity in world units per second. */
	v0: Vector3 | null
	arc: number
	turns: number
	tumble: number
	/** Seconds of sliding and bouncing after touchdown; 0 for soft arrivals. */
	settle: number
	slide: Vector3
	start?: (() => void) | undefined
	land?: (() => void) | undefined
	landed: boolean
	started: boolean
}
type Zone = "hand" | "pile" | "gone"
type Obj = {
	id: string
	card: Card | null
	key: string
	mesh: Mesh
	mat: ShaderMaterial
	zone: Zone
	pose: Pose
	/** Hand pose in screen pixels, sprung. */
	h: { x: number; y: number; w: number; rot: number; vx: number; vy: number; vw: number; vr: number; order: number }
	rank: number
	flight: Flight | null
	alpha: number
	fade: number
	dim: number
	glow: number
	wobble: number
	hidden: boolean
}
type Seat = { id: string; shown: number; incoming: number; angles: { a: number; s: number }[]; glow: number; x: number; z: number; scale: number; yaw: number; count: number }

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const ease = (t: number) => t * t * (3 - 2 * t)
const easeOut = (t: number) => 1 - (1 - t) ** 3
/** Angle between neighbouring cards in an opponent's fan. */
const fanStep = (n: number) => Math.min(0.17, 0.98 / Math.max(1, n - 1))
const hash = (s: string, salt = 0): number => {
	let h = 2166136261 ^ salt
	for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
	h = Math.imul(h ^ (h >>> 15), 2246822507)
	h ^= h >>> 13
	return (h >>> 0) / 4294967296
}
const pose = (): Pose => ({ pos: new Vector3(), quat: new Quaternion(), scale: 1 })
const copyPose = (a: Pose, b: Pose) => { a.pos.copy(b.pos); a.quat.copy(b.quat); a.scale = b.scale }

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1)
const FLAT = new Quaternion().setFromAxisAngle(X, -Math.PI / 2)
const FLIP = new Quaternion().setFromAxisAngle(Y, Math.PI)
const FLAT_DOWN = FLAT.clone().multiply(FLIP)
const STEP = CARD_T + 0.012
const DECK_STEP = CARD_T + 0.003
const GOLD = new Color("#ffc52e")
const HALO = new Color("#ffd23c")
const DARK = new Color("#1a0d06")
const WHITE = new Color("#ffffff")
const PAPER = ["#ff6b62", "#ffd84a", "#5fd07d", "#5fa8ff", "#ff9ed2", "#fffdf6"].map(c => new Color(c))
const colorOf = (c: GameColor) => new Color(CARD_COLORS[c].light)

export class Stage {
	readonly root = new Group()
	layout!: TableLayout
	private props!: TableProps
	private view!: RoomView
	private size = { w: 0, h: 0 }
	private f!: Framing
	private camPos = new Vector3()
	private camQuat = new Quaternion().setFromAxisAngle(X, -PITCH)
	private camUp = new Vector3(0, Math.cos(PITCH), -Math.sin(PITCH))
	private camFwd = new Vector3(0, -Math.sin(PITCH), -Math.cos(PITCH))
	private light = new Vector3(0, 1, 0)
	private shadowColor = DARK.clone()
	private shadowOpacity = 0.5

	private shared: SharedUniforms
	private cache: FaceCache
	private geo = createCardGeometry()
	private backs: InstancedMesh
	private soft = new SoftQuads(220)
	private particles = new Particles()
	private ring = createDirectionRing()
	private shocks = [createShockRing(), createShockRing(), createShockRing()]
	private sweep = createSweep()
	private skip = createSkipSign()
	private fx = new Group()

	private objs = new Map<string, Obj>()
	private seats: Seat[] = []
	private pileIds: string[] = []
	private handIds: string[] = []
	private pending: TableProps["pendingPlay"] = null
	private limbo: string | null = null
	private timers: { at: number; fn: () => void }[] = []
	private fallback: { at: number; view: RoomView } | null = null
	private now = 0
	private busyUntil = 0
	private turn: string | null = null
	private meGlow = 0
	private riffle = 1
	private deckShown = 0
	private deckShake = 0
	private deckGlow = 0
	private shake = 0
	private confettiUntil = 0
	private lastDraw = -1
	private lastSound: Partial<Record<SoundName, number>> = {}
	private drag: { id: string; pointer: number; x: number; y: number; sx: number; sy: number; ox: number; oy: number; moved: boolean; samples: { x: number; y: number; t: number }[] } | null = null
	private deckPointer: number | null = null
	private hover: string | null = null
	private el: HTMLElement | null = null
	private anon = 0
	private moving = true
	/** Set by the owner; called when something changed and a frame is needed. */
	wake: () => void = () => {}

	private p = pose()
	private v1 = new Vector3()
	private v2 = new Vector3()
	private v3 = new Vector3()
	private q1 = new Quaternion()
	private q2 = new Quaternion()
	private e1 = new Euler()
	private m1 = new Matrix4()

	constructor(private camera: PerspectiveCamera, anisotropy: number) {
		this.cache = new FaceCache(anisotropy)
		this.shared = { uBack: { value: this.cache.back }, uLight: { value: this.light }, uTint: { value: new Color("#fff") }, uTime: { value: 0 } }
		this.backs = new InstancedMesh(this.geo, createCardMaterial(this.shared, this.cache.back), 200)
		this.backs.frustumCulled = false
		this.backs.count = 0
		this.fx.add(this.ring, ...this.shocks, this.sweep, this.skip)
		this.sweep.visible = false
		for (const s of this.shocks) s.visible = false
		this.root.add(this.backs, this.soft.mesh, this.particles.mesh, this.fx)
	}

	setLight(l: CardLight): void {
		this.light.set(...l.direction).normalize()
		this.shared.uTint.value.set(l.tint)
		this.shadowColor.set(l.shadow)
		this.shadowOpacity = l.shadowOpacity
		this.wake()
	}

	// ---------------------------------------------------------------- props in

	setProps(props: TableProps, w: number, h: number): void {
		const first = !this.props
		const old = this.props
		this.props = props
		const resized = w !== this.size.w || h !== this.size.h
			|| old?.insets.top !== props.insets.top || old?.insets.bottom !== props.insets.bottom || old?.insets.side !== props.insets.side
		this.size = { w, h }
		if (this.cache.goldBorder !== props.view.goldBorder) {
			this.cache.goldBorder = props.view.goldBorder
			for (const o of this.objs.values()) if (o.card) this.show(o, o.card)
		}
		if (first || props.view.code !== this.view.code || props.view.you !== this.view.you) {
			this.pending = props.pendingPlay
			this.reset(props.view)
		} else {
			if (resized) this.relayout(true)
			if (props.pendingPlay !== old?.pendingPlay) this.changePending(props.pendingPlay)
			// The event batch for this version normally arrives in the same tick; without it, just show the state.
			if (props.view.version > this.view.version) this.fallback = { at: this.now + 0.09, view: props.view }
		}
		this.moving = true
		this.wake()
	}

	onEvents(events: GameEvent[], view: RoomView): void {
		if (!this.view || view.code !== this.view.code || view.you !== this.view.you || view.version < this.view.version) return
		this.fallback = null
		if (document.hidden) { this.reset(view); return }
		this.apply(view, events)
		this.moving = true
		this.wake()
	}

	/** Forget all motion and show `view` as it is. After a mere hiccup a finger may still be holding a card: `keepDrag`. */
	reset(view: RoomView = this.fallback?.view ?? this.view, keepDrag = false): void {
		for (const o of [...this.objs.values()]) this.remove(o)
		this.timers = []
		this.fallback = null
		this.busyUntil = this.now
		this.particles.clear()
		this.sweep.visible = this.skip.visible = false
		for (const s of this.shocks) s.visible = false
		this.confettiUntil = 0
		this.riffle = 1
		this.limbo = null
		if (!keepDrag) this.drag = null
		this.seats = []
		this.view = view
		this.layout = this.measure()
		this.f = { ...this.layout.framing }
		this.apply(view, [], true)
		this.moving = true
		this.wake()
	}

	private changePending(p: TableProps["pendingPlay"]): void {
		if (p) {
			this.pending = p
			this.limbo = null
			this.apply(this.view, [])
		} else if (this.pending) {
			// Confirmation and "no longer pending" can arrive in either order; wait a moment before returning cards.
			const was = this.pending
			this.after(0.16, () => {
				if (this.pending !== was) return
				this.pending = null
				this.apply(this.view, [])
			})
		}
	}

	private after(delay: number, fn: () => void): void { this.timers.push({ at: this.now + delay, fn }) }

	private measure(): TableLayout {
		return computeLayout(this.size.w, this.size.h, this.props.insets, this.handIds.length, opponentsOf(this.view).length)
	}

	private relayout(snapCamera = false): void {
		this.layout = this.measure()
		if (snapCamera) this.f = { ...this.layout.framing }
		opponentsOf(this.view).forEach((p, i) => {
			const spot = this.layout.seats[i]!
			let s = this.seats.find(s => s.id === p.id)
			if (!s) this.seats.push(s = { id: p.id, shown: 0, incoming: 0, angles: [], glow: 0, ...spot, count: p.cardCount })
			if (snapCamera) Object.assign(s, spot)
			s.count = p.cardCount
		})
		const ids = new Set(opponentsOf(this.view).map(p => p.id))
		this.seats = this.seats.filter(s => ids.has(s.id))
	}

	private sound(name: SoundName, buzz = false): void {
		if (this.now - (this.lastSound[name] ?? -1) < 0.05) return
		this.lastSound[name] = this.now
		playSound(name)
		if (buzz) haptic(name)
	}

	// ---------------------------------------------------------------- state -> cards

	private apply(view: RoomView, events: GameEvent[], snap = false): void {
		const still = this.props.reducedMotion
		const before = this.view
		this.view = view
		const inDiscard = new Set(view.discard.map(c => c.id))
		if (this.pending?.cards.some(c => inDiscard.has(c.id))) this.pending = null
		const pend = this.pending?.cards ?? []
		const away = new Set(pend.map(c => c.id))
		if (this.limbo) away.add(this.limbo)
		const hand = view.hand.filter(c => !away.has(c.id))
		const pile: Card[] = [...view.discard].reverse()
		for (const c of pend) pile.push(this.pending!.color ? { ...c, chosenColor: this.pending!.color } : c)

		const fresh = events.some(e => e.type === "game_started")
		if (fresh) for (const o of [...this.objs.values()]) { if (o.zone === "gone") continue; this.sendToDeck(o, 0) }

		this.handIds = hand.map(c => c.id)
		this.pileIds = pile.map(c => c.id)
		this.relayout(snap)

		// Plan entrances from the events. `t` walks along the batch so effects follow what caused them.
		let t = snap ? 0 : clamp(this.busyUntil - this.now, 0, 0.5)
		const start = t
		const entered = new Set<string>()
		const handSet = new Map(hand.map(c => [c.id, c]))
		const pileMap = new Map(pile.map((c, i) => [c.id, { c, i }]))
		const isMe = (id: string) => id === view.you

		if (!snap) for (const ev of events) switch (ev.type) {
			case "game_started": {
				this.riffle = still ? 1 : 0
				this.after(0.05, () => this.sound("shuffle"))
				t += still ? 0 : 0.55
				const order = [...opponentsOf(view).map(p => p.id), ...(view.you && hand.length ? [view.you] : [])]
				const total = Math.max(1, order.length * ev.handSize)
				const gap = Math.min(0.075, 1.7 / total)
				let k = 0
				for (let r = 0; r < ev.handSize; r++) for (const id of order) {
					const delay = t + k++ * gap
					if (isMe(id)) {
						const c = hand[r]
						if (!c) continue
						entered.add(c.id)
						this.drawToHand(c, delay, "deal")
					} else this.drawToSeat(id, delay, "deal")
				}
				t += k * gap + 0.3
				break
			}
			case "played": {
				let last = t
				ev.cards.forEach((c, i) => {
					const spot = pileMap.get(c.id)
					const o = this.objs.get(c.id)
					if (o?.zone === "pile") {
						if (o.flight) last = Math.max(last, o.flight.dur - o.flight.t)
						return
					}
					if (!spot || entered.has(c.id)) return
					entered.add(c.id)
					const delay = t + i * 0.16
					if (isMe(ev.playerId)) {
						const obj = o ?? this.spawn(c, "hand")
						if (!o) this.placeInHand(obj, { x: this.size.w / 2, y: this.layout.hand.top + 60, w: this.layout.hand.cardW, rot: 0, row: 0 })
						obj.rank = spot.i
						this.throwToPile(obj, delay, null)
					} else this.throwFromSeat(ev.playerId, c, spot.i, delay, ev.throw)
					last = Math.max(last, delay + (still ? 0.2 : 0.6))
				})
				t = last
				break
			}
			case "color_chosen":
				this.after(t, () => {
					this.burst(ev.color)
					this.repaint()
				})
				t += 0.25
				break
			case "reversed":
				this.after(t, () => this.runSweep(ev.direction))
				t += 0.3
				break
			case "skipped":
				this.after(t, () => this.stampSkip(ev.playerId))
				t += 0.25
				break
			case "combo":
				this.after(t, () => {
					this.shock(PILE_X, 0, GOLD, 3.4, this.pileTop() + 0.05)
					if (!still) this.shake = 1
				})
				break
			case "drew": {
				const gap = Math.min(0.13, 0.9 / Math.max(1, ev.count))
				for (let i = 0; i < ev.count; i++) {
					const c = isMe(ev.playerId) ? ev.cards?.[i] : undefined
					if (c && handSet.has(c.id)) {
						if (this.objs.get(c.id)?.zone === "hand") continue
						entered.add(c.id)
						this.drawToHand(handSet.get(c.id)!, t + i * gap, "draw")
					} else if (!isMe(ev.playerId)) this.drawToSeat(ev.playerId, t + i * gap, "draw")
				}
				t += ev.count * gap + 0.3
				break
			}
			case "reshuffled": {
				if (!still) this.after(t, () => { this.riffle = 0 })
				this.after(t, () => this.sound("shuffle"))
				let i = 0
				for (const o of this.objs.values()) if (o.zone === "pile" && !pileMap.has(o.id)) this.sendToDeck(o, t + i++ * 0.05)
				t += 0.35
				break
			}
			case "uno":
				this.after(t, () => {
					const at = this.seatPoint(ev.playerId)
					this.shockAt(at, GOLD, 1.5)
					if (!still) this.particles.burst(at, [GOLD, WHITE, PAPER[0]!], 26, 2.6, 1, 0.24 * this.near(at))
				})
				break
			case "won":
				this.after(t, () => {
					if (still) return
					this.confettiUntil = this.now + 3
					this.particles.burst(this.seatPoint(ev.playerId), PAPER, 40, 3.4, 1, 0.26 * this.near(this.seatPoint(ev.playerId)))
				})
				break
		}
		if (t > start) this.busyUntil = this.now + t

		// Now make every card agree with the view, whatever the events said.
		hand.forEach((c, i) => {
			let o = this.objs.get(c.id)
			if (!o || o.zone === "gone") {
				o = this.spawn(c, "hand")
				const slot = this.layout.hand.slots[i]!
				this.placeInHand(o, snap || still ? slot : { ...slot, y: this.size.h + slot.w })
				if (still && !snap) o.fade = 0
			} else if (o.zone === "pile") {
				o.zone = "hand"
				this.returnToHand(o)
			}
			o.h.order = i
		})
		pile.forEach((c, i) => {
			let o = this.objs.get(c.id)
			if (!o || o.zone === "gone") {
				o = this.spawn(c, "pile")
				o.rank = i
				if (!snap) o.fade = 0
				this.pilePose(o, o.pose)
			} else if (o.zone === "hand") {
				o.rank = i
				this.throwToPile(o, away.has(c.id) ? pend.findIndex(p => p.id === c.id) * 0.12 : 0, null)
			}
			o.rank = i
		})
		for (const o of [...this.objs.values()]) {
			if (o.zone === "gone") continue
			if (o.zone === "hand" && !handSet.has(o.id) && o.id !== this.limbo) this.remove(o)
			// Old cards stay until the new one has covered them.
			else if (o.zone === "pile" && !pileMap.has(o.id)) this.after(0.9, () => { if (this.objs.get(o.id) === o && !this.pileIds.includes(o.id)) this.remove(o) })
		}
		if (this.drag && !handSet.has(this.drag.id)) this.drag = null
		if (snap || !events.some(e => e.type === "color_chosen")) this.repaint(snap || before === view)

		const turn = view.status === "playing" ? view.currentPlayerId : null
		if (snap) {
			this.turn = turn
			this.deckShown = this.deckLayers()
			for (const s of this.seats) {
				s.shown = s.count
				s.angles = Array.from({ length: s.count }, (_, c) => ({ a: (c - (s.count - 1) / 2) * fanStep(s.count), s: 1 }))
			}
		} else if (turn !== this.turn) this.after(fresh ? t : Math.min(t, 0.75), () => this.startTurn())
	}

	private startTurn(): void {
		const turn = this.view.status === "playing" ? this.view.currentPlayerId : null
		if (turn === this.turn) return
		this.turn = turn
		if (turn !== this.view.you || this.props.reducedMotion) return
		// Playable cards hop one after the other to say "your turn, pick one of these".
		let i = 0
		for (const c of this.view.hand) {
			const o = this.objs.get(c.id)
			if (o && c.playable) this.after(0.05 + i++ * 0.06, () => { o.h.vy -= o.h.w * 6 })
		}
	}

	/** A wild turns into its chosen colour when it lands, not while it flies. */
	private repaint(all = true): void {
		const cards = [...this.view.discard, ...(this.pending?.cards.map(c => this.pending!.color ? { ...c, chosenColor: this.pending!.color } : c) ?? [])]
		for (const c of cards) {
			const o = this.objs.get(c.id)
			if (o && (all || !o.flight)) this.show(o, c)
		}
	}

	private spawn(card: Card | null, zone: Zone): Obj {
		const id = card?.id ?? `anon-${this.anon++}`
		const old = this.objs.get(id)
		if (old) this.remove(old)
		const mat = createCardMaterial(this.shared, this.cache.back)
		const mesh = new Mesh(this.geo, mat)
		mesh.matrixAutoUpdate = false
		mesh.frustumCulled = false
		const o: Obj = {
			id, card: null, key: "", mesh, mat, zone, pose: pose(), rank: 0, flight: null, alpha: 1, fade: 1, dim: 0, glow: 0, wobble: 0, hidden: false,
			h: { x: 0, y: 0, w: 60, rot: 0, vx: 0, vy: 0, vw: 0, vr: 0, order: 0 },
		}
		if (card) this.show(o, card)
		this.objs.set(id, o)
		this.root.add(mesh)
		return o
	}

	private show(o: Obj, card: Card): void {
		const key = this.cache.key(card)
		o.card = card
		if (o.key === key) return
		const tex: Texture = this.cache.acquire(card)
		if (o.key) this.cache.release(o.key)
		o.key = key
		o.mat.uniforms.uFace!.value = tex
	}

	private remove(o: Obj): void {
		if (this.objs.get(o.id) === o) this.objs.delete(o.id)
		this.root.remove(o.mesh)
		if (o.key) this.cache.release(o.key)
		o.key = ""
		o.mat.dispose()
	}

	// ---------------------------------------------------------------- places

	private pileY(rank: number): number { return 0.03 + rank * STEP }
	private pileTop(): number { return this.pileY(Math.max(0, this.pileIds.length - 1)) }

	/** Resting place on the pile: random looking but the same for a card on every device. */
	private pilePose = (o: Obj, out: Pose): void => {
		const yaw = (hash(o.id, 1) - 0.5) * 0.44
		out.pos.set(PILE_X + (hash(o.id, 2) - 0.5) * 0.26, this.pileY(o.rank), (hash(o.id, 3) - 0.5) * 0.2)
		out.quat.setFromAxisAngle(Y, yaw).multiply(FLAT)
		out.scale = 1
	}
	private deckPose = (out: Pose): void => {
		out.pos.set(DECK_X, 0.05 + this.deckShown * DECK_STEP, 0)
		out.quat.copy(FLAT_DOWN)
		out.scale = 1
	}
	private handDepth(): number { return this.f.dist * 0.5 }

	/** Hand cards live in pixels, parallel to the screen, so words are never distorted. */
	private handPose = (o: Obj, out: Pose): void => {
		const h = o.h, dragging = this.drag?.id === o.id && this.drag.moved
		const depth = this.handDepth() * (dragging ? 0.8 : 1 - h.order * 0.0045)
		this.fromScreen(h.x, h.y, depth, out.pos)
		const k = this.props.reducedMotion ? 0 : dragging ? 1 : 0.35
		this.e1.set(clamp(h.vy / 2600, -0.5, 0.5) * k, clamp(h.vx / 2600, -0.55, 0.55) * k, h.rot + Math.sin(o.wobble * 26) * o.wobble * 0.2)
		out.quat.copy(this.camQuat).multiply(this.q2.setFromEuler(this.e1))
		out.scale = (h.w * depth) / this.f.focal
	}
	private fromScreen(x: number, y: number, depth: number, out: Vector3): Vector3 {
		return out.copy(this.camPos).addScaledVector(this.camFwd, depth)
			.addScaledVector(X, ((x - this.f.cx) * depth) / this.f.focal)
			.addScaledVector(this.camUp, ((this.f.cy - y) * depth) / this.f.focal)
	}
	private seatQuat(s: Seat, out: Quaternion): Quaternion {
		return out.setFromAxisAngle(Y, s.yaw).multiply(this.q2.setFromAxisAngle(X, -0.72))
	}
	private seatPose = (s: Seat, out: Pose): void => {
		out.pos.set(s.x, SEAT_LIFT * s.scale, s.z)
		this.seatQuat(s, out.quat).multiply(FLIP)
		out.scale = s.scale
	}
	private seatPoint(id: string): Vector3 {
		const s = this.seats.find(s => s.id === id)
		if (s) return new Vector3(s.x, SEAT_LIFT * s.scale + 0.2, s.z)
		return this.fromScreen(this.size.w / 2, this.layout.hand.top + 10, this.handDepth() * 0.94, new Vector3())
	}
	/** Size correction so effects near the camera are not huge. */
	private near(at: Vector3): number { return at.distanceTo(this.camPos) / this.f.dist }

	private placeInHand(o: Obj, s: HandSlot): void {
		Object.assign(o.h, { x: s.x, y: s.y, w: s.w, rot: s.rot, vx: 0, vy: 0, vw: 0, vr: 0 })
		this.handPose(o, o.pose)
	}

	// ---------------------------------------------------------------- journeys

	private fly(o: Obj, delay: number, dur: number, to: (out: Pose) => void, opt: Partial<Flight> = {}): void {
		o.flight = {
			t: -delay, dur, from: null, to, v0: null, arc: 0.6, turns: 0, tumble: 0.25, settle: 0, slide: new Vector3(), landed: false, started: false, ...opt,
		}
		if (this.props.reducedMotion) { o.flight.t = -delay * 0.4; o.flight.dur = 0.01; o.flight.settle = 0 }
		this.moving = true
	}

	private drawToHand(card: Card, delay: number, sound: "deal" | "draw"): void {
		const o = this.spawn(card, "hand")
		o.hidden = true
		const i = this.handIds.indexOf(card.id)
		o.h.order = i
		this.placeInHand(o, this.layout.hand.slots[i]!)
		this.fly(o, delay, sound === "deal" ? 0.46 : 0.6, out => this.handPose(o, out), {
			arc: 0.4, tumble: 0,
			start: () => { o.hidden = false; this.deckPose(o.pose); this.sound(sound, sound === "draw") },
			land: () => { if (sound === "draw") this.sound("flip"); o.h.vy += o.h.w * 1.6 },
		})
	}

	private drawToSeat(id: string, delay: number, sound: "deal" | "draw"): void {
		const s = this.seats.find(s => s.id === id)
		if (!s) return
		s.incoming++
		const done = () => { s.incoming-- }
		if (this.props.reducedMotion) { this.after(delay * 0.4, done); return }
		const o = this.spawn(null, "gone")
		o.hidden = true
		this.fly(o, delay, 0.46, out => this.seatPose(s, out), {
			arc: 0.45, tumble: 0, turns: sound === "deal" ? 1 : 0,
			start: () => { o.hidden = false; this.deckPose(o.pose); this.sound(sound) },
			land: () => { done(); this.remove(o) },
		})
	}

	private sendToDeck(o: Obj, delay: number): void {
		o.zone = "gone"
		if (this.props.reducedMotion) { this.remove(o); return }
		this.fly(o, delay, 0.42, this.deckPose, { arc: 0.7, tumble: 0, land: () => this.remove(o) })
	}

	private returnToHand(o: Obj): void {
		const slot = this.layout.hand.slots[this.handIds.indexOf(o.id)]
		if (slot) Object.assign(o.h, { x: slot.x, y: slot.y, w: slot.w, rot: slot.rot, vx: 0, vy: 0, vw: 0, vr: 0 })
		if (this.props.reducedMotion) o.fade = 0
		this.fly(o, 0, 0.42, out => this.handPose(o, out), { arc: 0.5, tumble: 0, land: () => { o.wobble = 0.8 } })
	}

	private landing(o: Obj, slide: Vector3, hard: number): Partial<Flight> {
		return {
			settle: 0.38, slide,
			land: () => {
				this.sound("land", true)
				if (o.card && this.pileIds.includes(o.id)) this.repaint()
				if (this.props.reducedMotion) { o.fade = 0; return }
				this.shock(PILE_X, 0, new Color("#ffe7b8"), 2.1 + hard, this.pileY(o.rank) - 0.004)
				if (hard > 0.5) this.particles.burst(this.v3.set(PILE_X, this.pileY(o.rank) + 0.05, 0).clone(), [new Color("#ffe2ad")], 9, 1.4, 0, 0.12)
			},
		}
	}

	/** From your hand. `v` is the finger's release velocity in px per ms, or null for a tapped card. */
	private throwToPile(o: Obj, delay: number, v: { x: number; y: number; spin: number } | null): void {
		o.zone = "pile"
		const slide = new Vector3()
		let v0: Vector3 | null = null
		let turns = hash(o.id, 5) > 0.5 ? 1 : -1
		let dur = 0.58
		let arc = 0.55
		if (v) {
			const speed = Math.hypot(v.x, v.y)
			const k = (this.handDepth() / this.f.focal) * 1000
			v0 = new Vector3().addScaledVector(X, v.x * k).addScaledVector(this.camUp, -v.y * k)
			turns = speed < 0.35 ? 0 : Math.sign(v.spin || 1) * (speed > 2.4 ? 2 : 1)
			dur = clamp(0.62 - speed * 0.07, 0.4, 0.56)
			arc = speed < 0.35 ? 0.15 : 0.4
			slide.set(clamp(v.x * 0.09, -0.24, 0.24), 0, clamp(v.y * 0.09, -0.24, 0))
		} else slide.set(0, 0, -0.16)
		this.fly(o, delay, dur, out => this.pilePose(o, out), {
			v0, arc, turns, ...this.landing(o, slide, v ? 0.8 : 0.4),
			start: () => this.sound("throw", true),
		})
	}

	private throwFromSeat(id: string, card: Card, rank: number, delay: number, info?: ThrowInfo): void {
		const s = this.seats.find(s => s.id === id)
		// Fly in the wild's own black face; the colour bursts out on landing.
		const plain: Card = { ...card }
		delete plain.chosenColor
		const o = this.spawn(plain, "pile")
		o.rank = rank
		o.hidden = true
		if (!s) { o.hidden = false; o.fade = 0; this.pilePose(o, o.pose); return }
		s.incoming--
		const i = info ?? { vx: hash(card.id, 7) - 0.5, vy: hash(card.id, 8) * 0.8, spin: hash(card.id, 9) * 2 - 1 }
		const dir = new Vector3(PILE_X - s.x, 0, -s.z).normalize()
		const side = new Vector3(-dir.z, 0, dir.x)
		const v0 = dir.clone().multiplyScalar(3 + i.vy * 3).addScaledVector(side, i.vx * 5)
		const slide = dir.clone().multiplyScalar(0.12 + 0.12 * Math.abs(i.vy)).addScaledVector(side, i.vx * 0.12)
		this.fly(o, delay, 0.62 - 0.12 * Math.max(0, i.vy), out => this.pilePose(o, out), {
			v0, arc: 1.0, turns: Math.abs(i.spin) < 0.12 ? 0 : Math.sign(i.spin) * (Math.abs(i.spin) > 0.75 ? 2 : 1),
			...this.landing(o, slide, 0.6),
			start: () => { s.incoming++; o.hidden = false; this.seatPose(s, o.pose); this.sound("throw") },
		})
	}

	// ---------------------------------------------------------------- effects

	private shock(x: number, z: number, color: Color, size: number, y: number): void {
		if (this.props.reducedMotion) return
		const m = this.shocks.find(s => !s.visible) ?? this.shocks[0]!
		m.quaternion.copy(FLAT)
		m.position.set(x, y, z)
		m.scale.setScalar(size)
		m.material.uniforms.uColor!.value = color
		m.material.uniforms.uT!.value = 0
		m.visible = true
	}
	private shockAt(at: Vector3, color: Color, size: number): void {
		if (this.props.reducedMotion) return
		this.shock(at.x, at.z, color, size * this.near(at), at.y)
		const m = this.shocks.find(s => s.visible && s.material.uniforms.uT!.value === 0)
		m?.quaternion.copy(this.camQuat)
	}
	private burst(color: GameColor): void {
		const c = colorOf(color)
		this.ring.material.uniforms.uFlash!.value = 1
		if (this.props.reducedMotion) return
		const y = this.pileTop() + 0.06
		this.shock(PILE_X, 0, c, 4.6, y)
		this.after(0.12, () => this.shock(PILE_X, 0, c, 6.2, y))
		this.particles.burst(new Vector3(PILE_X, y + 0.1, 0), [c, new Color(CARD_COLORS[color].base), WHITE], 46, 3.2, 1, 0.24)
	}
	private runSweep(direction: number): void {
		this.ring.material.uniforms.uFlash!.value = 1
		if (this.props.reducedMotion) return
		this.sweep.visible = true
		this.sweep.material.uniforms.uT!.value = 0
		this.sweep.material.uniforms.uDir!.value = -direction
	}
	private stampSkip(id: string): void {
		const at = this.seatPoint(id)
		const s = this.seats.find(s => s.id === id)
		this.skip.position.copy(at)
		this.skip.quaternion.copy(this.camQuat)
		this.skip.userData = { t: 0, size: s ? s.scale * 1.7 : 1.1 * this.near(at) }
		this.skip.visible = true
	}

	// ---------------------------------------------------------------- frame

	/** Advances everything. Returns true while something is moving and the next frame must be drawn at full rate. */
	update(dt: number): boolean {
		if (!this.props) return false
		const still = this.props.reducedMotion
		this.now += dt
		const now = this.now
		this.shared.uTime.value = now
		let busy = this.drag !== null
		if (this.fallback && now >= this.fallback.at) { const v = this.fallback.view; this.fallback = null; this.apply(v, []) }
		if (this.timers.length) {
			const due = this.timers.filter(t => t.at <= now).sort((a, b) => a.at - b.at)
			this.timers = this.timers.filter(t => t.at > now)
			for (const d of due) d.fn()
			busy = true
		}
		if (this.fallback) busy = true

		// Camera: eases when the hand grows or shrinks by a row.
		const goal = this.layout.framing, k = 1 - Math.exp(-dt * 6)
		for (const key of ["dist", "cy", "focal"] as const) {
			const d = goal[key] - this.f[key]
			if (Math.abs(d) > Math.abs(goal[key]) * 1e-4) { this.f[key] += d * (still ? 1 : k); busy = true } else this.f[key] = goal[key]
		}
		this.f.cx = goal.cx; this.f.width = goal.width; this.f.height = goal.height
		this.shake = Math.max(0, this.shake - dt * 2.6)
		this.setCamera(now)

		this.soft.begin()
		busy = this.updateHand(dt, now) || busy
		for (const o of [...this.objs.values()]) {
			if (o.flight) { busy = true; this.updateFlight(o, dt) }
			else if (o.zone === "hand") this.handPose(o, o.pose)
			else if (o.zone === "pile") this.pilePose(o, o.pose)
			if (o.fade < 1) { o.fade = Math.min(1, o.fade + dt / 0.2); busy = true }
			this.place(o, dt)
		}
		busy = this.updateSeatsAndDeck(dt, now) || busy
		busy = this.updateEffects(dt, now) || busy
		this.soft.end()
		const was = this.moving
		this.moving = false
		return busy || was
	}

	private setCamera(now: number): void {
		const f = this.f, c = this.camera
		const jx = this.shake ? Math.sin(now * 70) * this.shake ** 2 * 5 : 0
		const jy = this.shake ? Math.cos(now * 83) * this.shake ** 2 * 5 : 0
		this.camPos.set(0, f.dist * Math.sin(PITCH), f.dist * Math.cos(PITCH))
		c.position.copy(this.camPos)
		c.quaternion.copy(this.camQuat)
		const near = 0.3, far = 140
		c.projectionMatrix.set(
			(2 * f.focal) / f.width, 0, (2 * jx) / f.width, 0,
			0, (2 * f.focal) / f.height, (2 * (f.cy + jy)) / f.height - 1, 0,
			0, 0, -(far + near) / (far - near), (-2 * far * near) / (far - near),
			0, 0, -1, 0,
		)
		c.projectionMatrixInverse.copy(c.projectionMatrix).invert()
		c.updateMatrixWorld()
	}

	private playableNow(id: string): boolean {
		return this.turn === this.view.you && this.view.currentPlayerId === this.view.you && !!this.view.hand.find(c => c.id === id)?.playable
	}

	private updateHand(dt: number, now: number): boolean {
		const still = this.props.reducedMotion
		const mine = this.turn !== null && this.turn === this.view.you && this.turn === this.view.currentPlayerId
		let busy = false
		this.handIds.forEach((id, i) => {
			const o = this.objs.get(id), s = this.layout.hand.slots[i]
			if (!o || !s) return
			const h = o.h, ch = s.w * CARD_H
			h.order = i
			const playable = this.playableNow(id), selected = this.props.selected.includes(id)
			let x = s.x, y = s.y, w = s.w, rot = s.rot, omega = 17, zeta = 0.72
			if (playable) y -= ch * 0.055
			if (selected) { y -= ch * 0.15; w *= 1.04 }
			if (this.hover === id && playable) { y -= ch * 0.03; w *= 1.03 }
			const d = this.drag
			if (d?.id === id) {
				if (d.moved && playable) {
					x = d.x - d.ox; y = d.y - d.oy; w = s.w * 1.1; rot = clamp(-h.vx / 5200, -0.3, 0.3); omega = 34; zeta = 0.82
				} else if (d.moved) { x += (d.x - d.sx) * 0.22; y += (d.y - d.sy) * 0.22; omega = 26 }
				else { y -= ch * 0.03; w *= 1.05 }
			}
			if (still && !d) { h.x = x; h.y = y; h.w = w; h.rot = rot; h.vx = h.vy = h.vw = h.vr = 0 } else {
				const steps = Math.max(1, Math.ceil(dt / 0.009)), st = dt / steps, a = omega * omega, b = 2 * zeta * omega
				for (let n = 0; n < steps; n++) {
					h.vx += ((x - h.x) * a - h.vx * b) * st; h.x += h.vx * st
					h.vy += ((y - h.y) * a - h.vy * b) * st; h.y += h.vy * st
					h.vw += ((w - h.w) * a - h.vw * b) * st; h.w += h.vw * st
					h.vr += ((rot - h.rot) * a - h.vr * b) * st; h.rot += h.vr * st
				}
				if (Math.abs(x - h.x) + Math.abs(y - h.y) + Math.abs(w - h.w) + (Math.abs(h.vx) + Math.abs(h.vy)) * 0.05 > 0.12) busy = true
				else { h.x = x; h.y = y; h.w = w; h.rot = rot; h.vx = h.vy = h.vw = h.vr = 0 }
			}
			if (o.wobble > 0) { o.wobble = Math.max(0, o.wobble - dt * 1.9); busy = true }
			const dim = mine && !playable ? 1 : 0, glow = playable ? (selected ? 1 : 0.8) : 0
			const kk = 1 - Math.exp(-dt * 9)
			o.dim += (dim - o.dim) * kk
			o.glow += (glow - o.glow) * kk
			if (Math.abs(dim - o.dim) + Math.abs(glow - o.glow) > 0.01) busy = true
		})

		// Soft dark bed behind the hand, turning golden on your turn.
		const held = this.handIds.filter(id => !this.objs.get(id)?.flight).length / Math.max(1, this.handIds.length)
		const g = (mine ? held : 0) - this.meGlow
		if (Math.abs(g) > 0.01) { this.meGlow += g * (1 - Math.exp(-dt * 5)); busy = true }
		const L = this.layout.hand
		if (L.slots.length) {
			const depth = this.handDepth() * 1.06, px = depth / this.f.focal
			this.fromScreen(this.size.w / 2, L.top + L.height / 2 + 14, depth, this.v1)
			const width = Math.min(this.size.w, Math.max(...L.slots.map(s => s.x)) - Math.min(...L.slots.map(s => s.x)) + L.cardW)
			this.soft.push(this.v1, this.camQuat, px, width * 0.9, L.height * 0.8, 70, 30, DARK, 0.5)
			if (this.meGlow > 0.01) {
				const pulse = still ? 0.8 : 0.72 + 0.28 * Math.sin(now * 3.4)
				this.soft.push(this.v1, this.camQuat, px, width + 10, L.height + 10, 46, 30, GOLD, 0.85 * this.meGlow * pulse, 0.75)
			}
		}
		return busy
	}

	private updateFlight(o: Obj, dt: number): void {
		const f = o.flight!
		f.t += dt
		if (f.t < 0) return
		if (!f.started) {
			f.started = true
			f.start?.()
			f.from = pose()
			copyPose(f.from, o.pose)
		}
		const to = this.p, from = f.from!
		f.to(to)
		const u = Math.min(1, f.t / f.dur)
		if (u < 1) {
			const span = this.v1.copy(to.pos).sub(from.pos)
			// Cubic Hermite: leaves with the release velocity, arrives along the slide direction.
			const u2 = u * u, u3 = u2 * u
			const m0 = this.v2.copy(f.v0 ?? span)
			if (f.v0) m0.multiplyScalar(f.dur).clampLength(0, span.length() * 1.6)
			const m1 = this.v3.copy(f.slide).multiplyScalar(3).addScaledVector(span, 0.25)
			o.pose.pos.copy(from.pos).multiplyScalar(2 * u3 - 3 * u2 + 1).addScaledVector(m0, u3 - 2 * u2 + u)
				.addScaledVector(to.pos, 3 * u2 - 2 * u3).addScaledVector(m1, u3 - u2)
				.addScaledVector(f.slide, -u)
			o.pose.pos.y = Math.max(o.pose.pos.y + f.arc * 4 * u * (1 - u), f.settle ? to.pos.y + 0.01 : 0.1)
			o.pose.quat.slerpQuaternions(from.quat, to.quat, ease(Math.min(1, u * 1.12)))
			const spin = f.turns * Math.PI * 2 * (1 - (1 - u) ** 1.7)
			o.pose.quat.multiply(this.q1.setFromAxisAngle(Z, spin))
			if (f.tumble) o.pose.quat.multiply(this.q1.setFromAxisAngle(X, Math.sin(u * Math.PI) * f.tumble))
			o.pose.scale = from.scale + (to.scale - from.scale) * ease(u)
			return
		}
		if (!f.landed) {
			f.landed = true
			f.land?.()
			if (o.flight !== f || !this.objs.has(o.id)) return
			f.to(to)
		}
		const w = f.settle ? (f.t - f.dur) / f.settle : 1
		copyPose(o.pose, to)
		if (w >= 1) { o.flight = null; return }
		const left = 1 - easeOut(w)
		o.pose.pos.addScaledVector(f.slide, -left)
		o.pose.pos.y += Math.abs(Math.sin(w * Math.PI * 2)) * 0.13 * (1 - w) ** 1.6
		this.q1.setFromAxisAngle(Y, -Math.sign(f.turns) * left * 0.22)
		o.pose.quat.premultiply(this.q1)
		o.pose.quat.multiply(this.q1.setFromAxisAngle(X, Math.sin(w * Math.PI * 2) * 0.07 * (1 - w)))
	}

	private place(o: Obj, dt: number): void {
		const p = o.pose, u = o.mat.uniforms
		o.mesh.visible = !o.hidden
		if (o.hidden) return
		const inHand = o.zone === "hand" && !o.flight
		if (o.zone !== "hand" && (o.dim > 0 || o.glow > 0)) {
			o.dim = Math.max(0, o.dim - dt * 5)
			o.glow = Math.max(0, o.glow - dt * 5)
		}
		u.uDim!.value = o.dim
		u.uGlow!.value = o.glow
		u.uFlat!.value += ((o.zone === "hand" ? 1 : 0.25) - u.uFlat!.value) * Math.min(1, dt * 8)
		u.uAlpha!.value = o.fade
		o.mat.transparent = o.fade < 1
		o.mesh.matrix.compose(p.pos, p.quat, this.v1.setScalar(p.scale))
		o.mesh.matrixWorldNeedsUpdate = true

		if (inHand) {
			const depth = this.handDepth() * 0.0026
			const lift = this.drag?.id === o.id && this.drag.moved ? 3 : 1
			this.v1.copy(p.pos).addScaledVector(this.camFwd, depth).addScaledVector(this.camUp, -0.035 * p.scale * lift).addScaledVector(X, 0.02 * p.scale * lift)
			this.soft.push(this.v1, p.quat, p.scale, 0.96, 1.46, 0.09 * lift, 0.1, DARK, 0.6)
			if (o.glow > 0.02) {
				const beat = this.props.reducedMotion ? 0.8 : 0.75 + 0.25 * Math.sin(this.now * 4.4)
				this.v1.copy(p.pos).addScaledVector(this.camFwd, depth * 0.7)
				this.soft.push(this.v1, p.quat, p.scale, 1.03, 1.53, 0.13, 0.12, GOLD, o.glow * beat, 0.45)
			}
			return
		}
		// One soft shadow per card on whatever is under it: sharp on contact, wide and faint when high.
		const overPile = Math.abs(p.pos.x - PILE_X) < 0.75 && Math.abs(p.pos.z) < 0.95
		const ground = o.zone === "pile" && (overPile || !o.flight) ? this.pileY(o.rank) - CARD_T / 2 - 0.004 : 0.012
		const height = Math.max(0, p.pos.y - ground)
		if (height > 3.2) return
		const up = this.v2.set(0, 1, 0).applyQuaternion(p.quat)
		this.q1.setFromAxisAngle(Y, Math.atan2(-up.x, -up.z)).multiply(FLAT)
		this.v1.set(p.pos.x - (this.light.x / this.light.y) * (height + 0.05), ground, p.pos.z - (this.light.z / this.light.y) * (height + 0.05))
		this.soft.push(this.v1, this.q1, p.scale, 0.97, 1.47, 0.07 + height * 0.2, 0.1, this.shadowColor, (this.shadowOpacity * o.fade) / (1 + height * 1.1))
	}

	private deckLayers(): number { return this.view.drawCount ? clamp(Math.ceil(this.view.drawCount / 6), 1, 14) : 0 }

	private updateSeatsAndDeck(dt: number, now: number): boolean {
		const still = this.props.reducedMotion
		let busy = false, n = 0
		const k = still ? 1 : 1 - Math.exp(-dt * 10)

		// Deck
		const want = this.deckLayers()
		this.deckShown = want
		if (this.riffle < 1) { this.riffle = Math.min(1, this.riffle + dt / 0.6); busy = true }
		if (this.deckShake > 0) { this.deckShake = Math.max(0, this.deckShake - dt * 2.4); busy = true }
		const canDraw = this.view.canDraw && this.turn === this.view.you && !this.pending
		const dg = (canDraw ? 1 : 0) - this.deckGlow
		if (Math.abs(dg) > 0.01) { this.deckGlow += dg * (1 - Math.exp(-dt * 6)); busy = true }
		const split = Math.sin(this.riffle * Math.PI), hop = still ? 0 : this.deckGlow * Math.max(0, Math.sin(now * 3.6)) * 0.09
		for (let i = 0; i < want; i++) {
			const j = hash(`d${i}`), dir = i % 2 ? 1 : -1
			this.v1.set(
				DECK_X + (j - 0.5) * 0.03 + dir * split * 0.52 + Math.sin(this.deckShake * 24) * this.deckShake * 0.08,
				0.045 + i * DECK_STEP * (1 + split * 1.2) + (i === want - 1 ? hop : 0), (hash(`e${i}`) - 0.5) * 0.03 + split * 0.12 * dir,
			)
			this.q1.setFromAxisAngle(Y, (j - 0.5) * 0.05 + dir * split * 0.22).multiply(FLAT_DOWN)
			this.backs.setMatrixAt(n++, this.m1.compose(this.v1, this.q1, this.v2.setScalar(1)))
		}
		if (want) {
			const top = want * DECK_STEP
			this.v1.set(DECK_X - (this.light.x / this.light.y) * top * 0.6, 0.012, -(this.light.z / this.light.y) * top * 0.6)
			this.soft.push(this.v1, FLAT, 1, 1.02 + top * 0.4, 1.52 + top * 0.3, 0.13, 0.12, this.shadowColor, this.shadowOpacity * 1.1)
			if (this.deckGlow > 0.01) {
				const beat = still ? 0.85 : 0.75 + 0.25 * Math.sin(now * 4.4)
				this.v1.set(DECK_X, 0.02, 0.02)
				this.soft.push(this.v1, FLAT, 1, 1.3 + beat * 0.1, 1.8 + beat * 0.1, 0.24, 0.2, GOLD, this.deckGlow, 0.1)
				this.soft.push(this.v1, FLAT, 1, 1.12, 1.62, 0.6, 0.16, GOLD, this.deckGlow * beat, 0.8)
			}
		}

		// Seats
		this.layout.seats.forEach((spot, i) => {
			const s = this.seats.find(s => s.id === opponentsOf(this.view)[i]?.id)
			if (!s) return
			for (const key of ["x", "z", "scale", "yaw"] as const) {
				if (Math.abs(spot[key] - s[key]) > 0.002) { s[key] += (spot[key] - s[key]) * k; busy = true } else s[key] = spot[key]
			}
			s.shown = Math.max(0, s.count - s.incoming)
			while (s.angles.length < s.shown) s.angles.push({ a: 0.5, s: 0 })
			const live = s.angles.length
			const step = fanStep(s.shown)
			this.seatQuat(s, this.q1)
			const q = this.q1.clone()
			const isTurn = this.turn === s.id
			const g = (isTurn ? 1 : 0) - s.glow
			if (Math.abs(g) > 0.01) { s.glow += g * (1 - Math.exp(-dt * 6)); busy = true }
			const bob = still ? 0 : s.glow * Math.sin(now * 3.2) * 0.035
			const size = s.scale * (1 + s.glow * 0.2)
			const fans = this.layout.fans
			for (let c = 0; c < live && n < 200; c++) {
				const it = s.angles[c]!, goal = c < s.shown ? (c - (s.shown - 1) / 2) * step : 0.6, gs = c < s.shown ? 1 : 0
				if (Math.abs(goal - it.a) + Math.abs(gs - it.s) > 0.004) { it.a += (goal - it.a) * k; it.s += (gs - it.s) * k; busy = true } else { it.a = goal; it.s = gs }
				if (it.s < 0.02 || !fans) continue
				const R = 1.55
				this.v1.set(Math.sin(it.a) * R, (Math.cos(it.a) - 1) * R, c * 0.028).multiplyScalar(size).applyQuaternion(q)
				this.v1.x += s.x; this.v1.y += (SEAT_LIFT + bob + s.glow * 0.08) * s.scale; this.v1.z += s.z
				this.q2.setFromAxisAngle(Z, -it.a)
				this.backs.setMatrixAt(n++, this.m1.compose(this.v1, this.q2.premultiply(q).multiply(FLIP), this.v2.setScalar(size * it.s)))
			}
			while (s.angles.length > s.shown && s.angles[s.angles.length - 1]!.s < 0.03) s.angles.pop()
			if (live && fans) {
				this.v1.set(s.x, 0.014, s.z + 0.1 * s.scale)
				this.soft.push(this.v1, FLAT, s.scale, 1.5, 0.35, 0.42, 0.2, this.shadowColor, this.shadowOpacity * 0.8)
			}
			if (s.glow > 0.01 && !fans) {
				// No cards to light up: a glow behind the name plate.
				this.v1.set(s.x, SEAT_LIFT * s.scale, s.z)
				this.soft.push(this.v1, this.camQuat, s.scale, 2.6, 2.8, 0.9, 0.8, GOLD, s.glow * (still ? 0.9 : 0.8 + 0.2 * Math.sin(now * 3.2)), 0.1)
			} else if (s.glow > 0.01) {
				const pulse = still ? 0.9 : 0.8 + 0.2 * Math.sin(now * 3.2)
				// Spotlight on the table, then a bright halo hugging the fan.
				this.v1.set(s.x, 0.018, s.z + 0.3 * s.scale)
				this.soft.push(this.v1, FLAT, s.scale, 2.6, 1.2, 0.8, 0.6, GOLD, s.glow * pulse, 0.4)
				this.v1.set(0, 0.02, -0.12).multiplyScalar(size).applyQuaternion(q)
				this.v1.x += s.x; this.v1.y += (SEAT_LIFT + bob + s.glow * 0.08) * s.scale; this.v1.z += s.z
				const wide = 1.15 + Math.min(1.35, step * Math.max(0, s.shown - 1) * 1.55)
				this.soft.push(this.v1, q, size, wide + 0.5, 2.05, 0.55, 0.6, GOLD, s.glow * pulse, 0.15)
				this.soft.push(this.v1, q, size, wide + 0.22, 1.8, 0.14, 0.45, HALO, s.glow, 0)
			}
		})
		this.backs.count = n
		this.backs.visible = n > 0
		this.backs.instanceMatrix.needsUpdate = true
		return busy
	}

	private updateEffects(dt: number, now: number): boolean {
		let busy = false
		const still = this.props.reducedMotion
		const r = this.ring.material.uniforms
		const live = this.view.status === "playing" && this.view.discard.length + this.pileIds.length > 0
		this.ring.position.set((PILE_X + DECK_X) / 2, 0.008, 0.02)
		const ga = live && this.view.activeColor ? 1 : 0
		if (Math.abs(ga - (r.uAlpha!.value as number)) > 0.01) { r.uAlpha!.value += (ga - (r.uAlpha!.value as number)) * (1 - Math.exp(-dt * 5)); busy = true }
		if (this.view.activeColor) (r.uColor!.value as Color).lerp(colorOf(this.view.activeColor), 1 - Math.exp(-dt * 7))
		if (!still) r.uPhase!.value = (now * 0.32) % 1
		r.uDir!.value = -this.view.direction
		if ((r.uFlash!.value as number) > 0) { r.uFlash!.value = Math.max(0, (r.uFlash!.value as number) - dt * 0.9); busy = true }
		this.ring.visible = (r.uAlpha!.value as number) > 0.01

		for (const s of this.shocks) if (s.visible) {
			const t = s.material.uniforms.uT!
			t.value += dt / 0.65
			if (t.value >= 1) s.visible = false
			busy = true
		}
		if (this.sweep.visible) {
			const t = this.sweep.material.uniforms.uT!
			t.value += dt / 1.25
			const T = this.layout.table
			const seatRow = this.seats.length ? Math.min(...this.seats.map(s => s.z)) : -2
			const rz = (1.9 - seatRow) / 2
			this.sweep.position.set(0, 0.03, 1.9 - rz)
			this.sweep.scale.set(Math.min(T.rx, (this.size.w / this.f.focal) * this.f.dist * 0.55) * 2, rz * 2 / 0.86, 1)
			if (t.value >= 1) this.sweep.visible = false
			busy = true
		}
		if (this.skip.visible) {
			const u = this.skip.userData as { t: number; size: number }
			u.t += dt
			const pop = still ? 1 : u.t < 0.18 ? 1.9 - 0.9 * easeOut(u.t / 0.18) : 1 + Math.sin((u.t - 0.18) * 20) * 0.08 * Math.exp(-(u.t - 0.18) * 7)
			this.skip.scale.setScalar(u.size * pop)
			this.skip.material.opacity = Math.min(1, u.t * 12) * (1 - clamp((u.t - 1.05) / 0.3, 0, 1))
			if (u.t > 1.35) this.skip.visible = false
			busy = true
		}
		if (now < this.confettiUntil) {
			busy = true
			for (let i = 0; i < Math.max(1, Math.round(dt * 75)); i++) {
				const depth = this.f.dist * (0.42 + Math.random() * 0.4), px = depth / this.f.focal
				const at = this.fromScreen(Math.random() * this.size.w, -20 - Math.random() * 50, depth, new Vector3())
				const vel = this.camUp.clone().multiplyScalar(-this.size.h * px * (0.28 + Math.random() * 0.2)).addScaledVector(X, (Math.random() - 0.5) * 70 * px)
				this.particles.add({
					pos: at, vel, color: PAPER[Math.floor(Math.random() * PAPER.length)]!, size: (11 + Math.random() * 9) * px, max: 3.4,
					shape: 2, spin: (Math.random() - 0.5) * 6, flipV: 5 + Math.random() * 7, drag: 0,
				})
			}
		}
		if (this.particles.active) busy = true
		this.particles.update(dt, this.camQuat)
		return busy
	}

	// ---------------------------------------------------------------- pointer

	attach(el: HTMLElement): () => void {
		this.el = el
		const at = (e: PointerEvent) => {
			const r = el.getBoundingClientRect()
			return { x: e.clientX - r.left, y: e.clientY - r.top }
		}
		const down = (e: PointerEvent) => {
			if (e.button !== 0 || this.drag || this.deckPointer !== null || !this.props) return
			const { x, y } = at(e)
			const id = this.pick(x, y)
			if (id) {
				const h = this.objs.get(id)!.h
				this.drag = { id, pointer: e.pointerId, x, y, sx: x, sy: y, ox: x - h.x, oy: y - h.y, moved: false, samples: [{ x, y, t: e.timeStamp }] }
			} else if (this.overDeck(x, y)) this.deckPointer = e.pointerId
			else return
			try { el.setPointerCapture(e.pointerId) } catch { /* pointer already gone */ }
			this.moving = true
			this.wake()
		}
		const move = (e: PointerEvent) => {
			const { x, y } = at(e)
			const d = this.drag
			if (!d) {
				if (e.pointerType === "mouse") {
					const id = this.pick(x, y)
					this.hover = id
					el.style.cursor = (id && this.playableNow(id)) || (this.view?.canDraw && this.overDeck(x, y)) ? "pointer" : ""
					this.moving = true
					this.wake()
				}
				return
			}
			if (d.pointer !== e.pointerId) return
			d.x = x; d.y = y
			if (!d.moved && Math.hypot(x - d.sx, y - d.sy) > (e.pointerType === "mouse" ? 5 : 10)) d.moved = true
			for (const s of e.getCoalescedEvents?.() ?? []) { const p = at(s); d.samples.push({ ...p, t: s.timeStamp }) }
			d.samples.push({ x, y, t: e.timeStamp })
			while (d.samples.length > 2 && e.timeStamp - d.samples[0]!.t > 90) d.samples.shift()
			this.wake()
		}
		const up = (e: PointerEvent) => {
			if (this.deckPointer === e.pointerId) {
				this.deckPointer = null
				this.tapDeck()
				return
			}
			const d = this.drag
			if (!d || d.pointer !== e.pointerId) return
			const p = at(e)
			d.x = p.x; d.y = p.y
			this.drag = null
			this.release(d, e.timeStamp)
			this.moving = true
			this.wake()
		}
		const cancel = (e: PointerEvent) => {
			if (this.deckPointer === e.pointerId) this.deckPointer = null
			if (this.drag?.pointer === e.pointerId) this.drag = null
			this.moving = true
			this.wake()
		}
		const leave = () => { this.hover = null; this.moving = true; this.wake() }
		el.addEventListener("pointerdown", down)
		el.addEventListener("pointermove", move)
		el.addEventListener("pointerup", up)
		el.addEventListener("pointercancel", cancel)
		el.addEventListener("lostpointercapture", cancel)
		el.addEventListener("pointerleave", leave)
		return () => {
			el.removeEventListener("pointerdown", down)
			el.removeEventListener("pointermove", move)
			el.removeEventListener("pointerup", up)
			el.removeEventListener("pointercancel", cancel)
			el.removeEventListener("lostpointercapture", cancel)
			el.removeEventListener("pointerleave", leave)
			this.el = null
		}
	}

	/** Topmost hand card under a point, else the nearest one within a finger's width. */
	private pick(x: number, y: number): string | null {
		let near: string | null = null, best = 16
		for (let i = this.handIds.length - 1; i >= 0; i--) {
			const o = this.objs.get(this.handIds[i]!)
			if (!o || (o.flight && o.flight.t < o.flight.dur * 0.7)) continue
			const h = o.h, dx = x - h.x, dy = y - h.y, c = Math.cos(h.rot), s = Math.sin(h.rot)
			const lx = Math.abs(dx * c - dy * s) - h.w / 2, ly = Math.abs(dx * s + dy * c) - (h.w * CARD_H) / 2
			const d = Math.hypot(Math.max(0, lx), Math.max(0, ly))
			if (d === 0) return o.id
			if (d < best) { best = d; near = o.id }
		}
		return near
	}

	private overDeck(x: number, y: number): boolean {
		const p = project(this.f, DECK_X, this.deckShown * DECK_STEP * 0.6, 0), px = this.f.focal / p.depth
		return Math.abs(x - p.x) < px * 0.62 + 8 && Math.abs(y - p.y) < px * 0.72 + 10
	}

	private tapDeck(): void {
		if (this.view.canDraw && this.now - this.lastDraw > 0.35) {
			this.lastDraw = this.now
			this.props.onDraw()
		} else if (!this.view.canDraw) this.deckShake = 1
		this.moving = true
		this.wake()
	}

	private release(d: NonNullable<Stage["drag"]>, time: number): void {
		const o = this.objs.get(d.id)
		if (!o) return
		const playable = this.playableNow(d.id)
		if (!playable) { o.wobble = 1; return }
		if (!d.moved) { this.props.onTapCard(d.id); return }
		// Velocity over the last moments before release; holding still first means no throw.
		const recent = d.samples.filter(s => time - s.t < 90)
		const a = recent[0]
		const ms = a ? Math.max(8, time - a.t) : 1
		const vx = a ? (d.x - a.x) / ms : 0, vy = a ? (d.y - a.y) / ms : 0
		const speed = Math.hypot(vx, vy)
		const pile = project(this.f, PILE_X, this.pileTop(), 0), px = this.f.focal / pile.depth
		const tx = pile.x - o.h.x, ty = pile.y - o.h.y, tl = Math.max(1, Math.hypot(tx, ty))
		const aimed = speed > 0.32 && vy < 0 && ((vx * tx + vy * ty) / (speed * tl) > 0.55 || -vy / speed > 0.72)
		const dropped = Math.abs(tx) < px * 1.15 && Math.abs(ty) < px * 1.3 && speed < 1.2
		if (!aimed && !dropped) return
		const spin = clamp(vx * 0.35 + (-d.ox / o.h.w) * speed * 0.9, -1, 1)
		const wild = o.card?.color === "black"
		if (!wild) {
			// Fly now; the matching pendingPlay arrives within a frame or two. If it never does, the card comes home.
			this.limbo = d.id
			o.rank = this.pileIds.length
			this.throwToPile(o, 0, { x: vx, y: vy, spin })
			this.handIds = this.handIds.filter(i => i !== d.id)
			this.layout = this.measure()
			this.after(0.7, () => {
				if (this.limbo !== d.id) return
				this.limbo = null
				this.apply(this.view, [])
			})
		}
		this.props.onThrowCard(d.id, { vx: clamp(vx / 2.5, -1, 1), vy: clamp(-vy / 2.5, -1, 1), spin })
	}

	/** Numbers for the dev harness. */
	stats(): { cards: number; textures: number } { return { cards: this.objs.size, textures: this.cache.size } }

	dispose(): void {
		for (const o of [...this.objs.values()]) this.remove(o)
		this.timers = []
		this.soft.dispose()
		this.particles.dispose()
		disposeGroup(this.fx)
		;(this.backs.material as ShaderMaterial).dispose()
		this.backs.dispose()
		this.geo.dispose()
		this.cache.dispose()
		this.root.clear()
		if (this.el) this.el.style.cursor = ""
	}
}
