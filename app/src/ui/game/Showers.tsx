import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { SHOWER_EMOJIS, type RoomView, type Shower } from "../../../shared/types"
import { haptic, playSound } from "../../audio"
import { subscribeShowers } from "../../net/store"
import { setSettings, useSettings } from "../settings"

/** Never more than this on screen, however fast people tap: the oldest make room. */
const MAX_DROPS = 150
const NOTE_MS = 2200

type Drop = {
	sprite: HTMLCanvasElement
	born: number
	life: number
	x: number
	from: number
	to: number
	size: number
	sway: number
	turn: number
}

const SPRITE = 128
const sprites = new Map<string, HTMLCanvasElement>()
/** Drawing a picture is much cheaper than drawing emoji text each frame. */
const spriteOf = (emoji: string): HTMLCanvasElement => {
	let c = sprites.get(emoji)
	if (!c) {
		c = document.createElement("canvas")
		c.width = c.height = SPRITE
		const g = c.getContext("2d")!
		g.font = `${SPRITE * 0.76}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`
		g.textAlign = "center"
		g.textBaseline = "middle"
		g.fillText(emoji, SPRITE / 2, SPRITE * 0.54)
		sprites.set(emoji, c)
	}
	return c
}

const between = (a: number, b: number) => a + Math.random() * (b - a)

/** Where the emojis fall, in pixels of `canvas`; null if that player is not on screen. */
const areaOf = (canvas: HTMLElement, playerId: string, me: boolean) => {
	const W = canvas.clientWidth, H = canvas.clientHeight
	if (me) return { x: W / 2, half: Math.min(W * 0.44, 460), top: H * 0.5, bottom: H * 0.94 }
	const seat = document.querySelector(`[data-seat="${CSS.escape(playerId)}"]`)?.getBoundingClientRect()
	if (!seat) return null
	const base = canvas.getBoundingClientRect()
	const top = seat.top - base.top
	// Down over their cards, which hang below the name in 3D.
	return { x: seat.left - base.left + seat.width / 2, half: Math.max(46, seat.width * 0.7), top, bottom: top + seat.height * 1.9 }
}

const makeDrops = (shower: Shower, me: boolean, calm: boolean, canvas: HTMLElement): Drop[] => {
	const area = areaOf(canvas, shower.to, me)
	if (!area) return []
	const sprite = spriteOf(shower.emoji)
	const now = performance.now()
	const big = me ? 1.35 : canvas.clientWidth >= 700 && canvas.clientHeight >= 700 ? 1.2 : 1
	const n = calm ? 5 : me ? 30 : 22
	return Array.from({ length: n }, (_, i): Drop => {
		// Spread evenly with some disorder, so a shower never leaves a gap.
		const x = area.x + area.half * (((i + 0.5) / n) * 2 - 1)
		if (calm) {
			// Less movement: a few fade in and out in place.
			const y = area.top + (area.bottom - area.top) * (i % 2 ? 0.6 : 0.3)
			return { sprite, born: now, life: 1700, x, from: y, to: y, size: 30 * big, sway: 0, turn: 0 }
		}
		return {
			sprite, born: now + Math.random() * 520, life: between(850, 1350), x: x + between(-14, 14),
			from: area.top - between(30, 80), to: area.bottom + between(-16, 26), size: between(22, 36) * big,
			sway: between(-14, 14), turn: between(-0.9, 0.9),
		}
	})
}

/** Emoji rain over whoever was tapped, above both tables, and a note telling you who sent yours. */
export const Showers = ({ view, calm, noteBottom }: { view: RoomView; calm: boolean; noteBottom: number }) => {
	const ref = useRef<HTMLCanvasElement>(null)
	const [note, setNote] = useState("")
	const latest = useRef({ view, calm })
	latest.current = { view, calm }

	useEffect(() => {
		const canvas = ref.current!
		const g = canvas.getContext("2d")!
		let drops: Drop[] = []
		let raf = 0, sounded = 0
		let timer: ReturnType<typeof setTimeout> | undefined

		const frame = () => {
			const dpr = Math.min(2, devicePixelRatio || 1)
			const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr)
			if (canvas.width !== w || canvas.height !== h) {
				canvas.width = w
				canvas.height = h
			}
			g.setTransform(1, 0, 0, 1, 0, 0)
			g.clearRect(0, 0, w, h)
			const now = performance.now()
			drops = drops.filter(d => now < d.born + d.life)
			for (const d of drops) {
				const t = (now - d.born) / d.life
				if (t < 0) continue
				const y = d.from + (d.to - d.from) * (0.4 * t + 0.6 * t * t)
				const angle = d.turn * (t * 2 - 1)
				const c = Math.cos(angle) * dpr, s = Math.sin(angle) * dpr
				g.globalAlpha = Math.min(1, t * 8, (1 - t) * 4)
				g.setTransform(c, s, -s, c, (d.x + d.sway * Math.sin(t * 5)) * dpr, y * dpr)
				g.drawImage(d.sprite, -d.size / 2, -d.size / 2, d.size, d.size)
			}
			raf = drops.length ? requestAnimationFrame(frame) : 0
		}

		const unsubscribe = subscribeShowers(shower => {
			const { view, calm } = latest.current
			const me = shower.to === view.you
			if (me) {
				setNote(`${shower.emoji} from ${view.players.find(p => p.id === shower.from)?.name ?? "a friend"}!`)
				clearTimeout(timer)
				timer = setTimeout(() => setNote(""), NOTE_MS)
			}
			if (document.hidden) return
			if (me || shower.from === view.you) {
				const now = performance.now()
				if (now - sounded > 150) {
					sounded = now
					playSound("shower")
					haptic("shower")
				}
			}
			drops = [...drops, ...makeDrops(shower, me, calm, canvas)].slice(-MAX_DROPS)
			raf ||= requestAnimationFrame(frame)
		})
		return () => {
			unsubscribe()
			cancelAnimationFrame(raf)
			clearTimeout(timer)
		}
	}, [])

	return (
		<>
			<canvas ref={ref} className="showers" aria-hidden="true" />
			<div className="shower-note" role="status" style={{ bottom: noteBottom + 8 }}>{note && <span>{note}</span>}</div>
		</>
	)
}

/** Shows what a tap sends, and changes it. */
export const EmojiButton = () => {
	const [open, setOpen] = useState(false)
	const emoji = useSettings(s => s.emoji)
	return (
		<>
			<button className="round" onClick={() => setOpen(true)} aria-label={`Change your shower emoji, now ${emoji}`} aria-haspopup="dialog" aria-expanded={open}>{emoji}</button>
			{open && <EmojiPicker onClose={() => setOpen(false)} />}
		</>
	)
}

const EmojiPicker = ({ onClose }: { onClose: () => void }) => {
	const emoji = useSettings(s => s.emoji)
	const ref = useRef<HTMLDivElement>(null)
	useEffect(() => {
		const before = document.activeElement as HTMLElement | null
		ref.current?.focus()
		return () => before?.focus?.()
	}, [])
	useEffect(() => {
		const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose() }
		addEventListener("keydown", key)
		return () => removeEventListener("keydown", key)
	})
	// The clear veil takes the outside tap, so closing the picker never plays a card.
	return createPortal(
		<div className="emoji-veil" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
			<div ref={ref} tabIndex={-1} className="emoji-picker" role="dialog" aria-modal="true" aria-label="Pick your shower emoji">
				<p>Pick one, then tap a friend!</p>
				<div className="emoji-choices" role="radiogroup" aria-label="Emoji">
					{SHOWER_EMOJIS.map(e => (
						<button
							key={e} role="radio" aria-checked={e === emoji} aria-label={e}
							onClick={() => { setSettings({ emoji: e }); playSound("tap"); onClose() }}
						>{e}</button>
					))}
				</div>
			</div>
		</div>,
		document.body,
	)
}
