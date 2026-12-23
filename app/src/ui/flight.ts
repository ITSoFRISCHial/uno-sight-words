/**
 * Every card that moves across the screen (drag, throw, draw, deal) is a sprite in one fixed overlay on <body>,
 * moved by transform only. iOS WebKit leaves trails when something with a shadow or filter moves among the fan,
 * pile and HUD, so nothing here uses filters, and each sprite's shadow is painted inside its own layer's padding.
 */

/** Top-left and width of a card, in viewport pixels. */
export type Box = { x: number; y: number; w: number }

/** Room inside the sprite for its shadow (see .sprite in game.css). */
const PAD = 28

let layer: HTMLDivElement | null = null

export const makeSprite = (source: HTMLCanvasElement, width: number) => {
	if (!layer?.isConnected) {
		layer = document.createElement("div")
		layer.className = "flight-layer"
		layer.setAttribute("aria-hidden", "true")
		document.body.appendChild(layer)
	}
	const el = document.createElement("div")
	el.className = "sprite"
	el.style.width = `${width + PAD * 2}px`
	el.style.height = `${width * 1.5 + PAD * 2}px`
	const copy = document.createElement("canvas")
	copy.width = source.width
	copy.height = source.height
	copy.getContext("2d")!.drawImage(source, 0, 0)
	el.appendChild(copy)

	const transform = (at: Box, rotate = 0) =>
		`translate3d(${at.x + at.w / 2 - width / 2 - PAD}px, ${at.y + at.w * 0.75 - width * 0.75 - PAD}px, 0) rotate(${rotate}deg) scale(${at.w / width})`
	return {
		el,
		transform,
		place(at: Box, rotate = 0) {
			el.style.transform = transform(at, rotate)
			if (!el.isConnected) layer!.appendChild(el)
		},
		remove: () => el.remove(),
	}
}

type Flight = {
	from: Box
	to: Box
	fromRotate?: number
	toRotate?: number
	duration: number
	delay?: number
	fade?: number
	/** The real element at the destination, hidden until the sprite arrives. */
	hide?: HTMLElement | null
	done?: () => void
}

/** Flies a copy of a card. Returns a cancel function; safe to call after it has landed. */
export const fly = (source: HTMLCanvasElement, f: Flight): (() => void) => {
	const sprite = makeSprite(source, f.to.w)
	const start = sprite.transform(f.from, f.fromRotate)
	const end = sprite.transform(f.to, f.toRotate)
	if (f.hide) f.hide.style.visibility = "hidden"
	sprite.place(f.from, f.fromRotate)
	const animation = sprite.el.animate(
		[{ transform: start, opacity: 1 }, { transform: end, opacity: f.fade ?? 1 }],
		{ duration: f.duration, delay: f.delay ?? 0, easing: "cubic-bezier(.2,.8,.25,1.05)", fill: "both" },
	)
	let over = false
	const finish = (arrived: boolean) => {
		if (over) return
		over = true
		clearTimeout(timer)
		animation.cancel()
		sprite.remove()
		if (f.hide) f.hide.style.visibility = ""
		if (arrived) f.done?.()
	}
	animation.onfinish = () => finish(true)
	// A backgrounded tab may never report the finish; no card may stay stuck.
	const timer = setTimeout(() => finish(true), f.duration + (f.delay ?? 0) + 300)
	return () => finish(false)
}
