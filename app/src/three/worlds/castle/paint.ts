import { CanvasTexture, SRGBColorSpace } from "three"

/** Storybook look from 2D canvas brushes, seeded so the castle is the same every time. */
export type Ctx = CanvasRenderingContext2D

export const rng = (seed: number) => () => {
	seed = (seed + 0x6d2b79f5) | 0
	let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

export const canvas = (w: number, h: number, draw: (c: Ctx, w: number, h: number) => void): CanvasTexture => {
	const el = document.createElement("canvas")
	el.width = Math.max(1, Math.round(w))
	el.height = Math.max(1, Math.round(h))
	draw(el.getContext("2d")!, el.width, el.height)
	const t = new CanvasTexture(el)
	t.colorSpace = SRGBColorSpace
	t.anisotropy = 4
	return t
}

const TAU = Math.PI * 2
const disc = (c: Ctx, x: number, y: number, rx: number, ry = rx, rot = 0) => {
	c.beginPath()
	c.ellipse(x, y, rx, ry, rot, 0, TAU)
	c.fill()
}
const glow = (c: Ctx, x: number, y: number, r: number, inner: string, outer: string) => {
	const g = c.createRadialGradient(x, y, 0, x, y, r)
	g.addColorStop(0, inner)
	g.addColorStop(1, outer)
	c.fillStyle = g
	c.fillRect(x - r, y - r, r * 2, r * 2)
}
const across = (c: Ctx, x0: number, x1: number, stops: string[]) => {
	const g = c.createLinearGradient(x0, 0, x1, 0)
	stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s))
	return g
}
const down = (c: Ctx, y0: number, y1: number, stops: [number, string][]) => {
	const g = c.createLinearGradient(0, y0, 0, y1)
	for (const [o, s] of stops) g.addColorStop(o, s)
	return g
}

export const softDot = (c: Ctx, W: number, H: number): void => {
	const g = c.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W / 2)
	g.addColorStop(0, "rgba(255,255,255,1)")
	g.addColorStop(0.22, "rgba(255,255,255,.55)")
	g.addColorStop(0.6, "rgba(255,255,255,.12)")
	g.addColorStop(1, "rgba(255,255,255,0)")
	c.fillStyle = g
	c.fillRect(0, 0, W, H)
}

// ---------------------------------------------------------------- distant castle

export type Tower = { x: number; base: number; w: number; h: number; roof: number; haze: number; teal: boolean }
export type Spot = { x: number; y: number; size: number }

/** Where the towers stand, in screen pixels, so pennants and window glints can be put on them. */
export const castlePlan = (W: number, low: number, high: number, wide: boolean): { towers: Tower[]; tips: (Spot & { haze: number })[]; windows: Spot[] } => {
	const towers: Tower[] = []
	const rise = low - high
	const u = Math.max(20, Math.min(W * 0.095, rise * 0.34, 84))
	const cluster = (cx: number, k: number, haze: number, teal: number, spread: [number, number, number][]) =>
		spread.forEach(([dx, hh, ww], i) => {
			const w = u * ww * k, total = rise * hh * k
			const roof = Math.min(total * 0.42, w * 1.7)
			towers.push({ x: cx + dx * u * k, base: low, w, h: total - roof, roof, haze, teal: (i + teal) % 3 === 0 })
		})
	// The far keep first, so nearer towers overlap it.
	cluster(W * 0.63, 0.55, 0.55, 1, [[-1.3, 0.8, 0.8], [1.2, 0.72, 0.8], [0, 1, 1.2]])
	cluster(W * (wide ? 0.225 : 0.18), 1, 0.08, 0, [[-1.75, 0.58, 0.72], [1.7, 0.45, 0.68], [-0.85, 0.78, 0.82], [0.95, 0.66, 0.78], [0, 0.97, 1.1]])
	cluster(W * (wide ? 0.785 : 0.835), 0.94, 0.14, 2, [[-1.6, 0.5, 0.7], [1.75, 0.62, 0.72], [0.9, 0.82, 0.82], [-0.65, 1.04, 1]])
	const tips = towers.map(t => ({ x: t.x, y: t.base - t.h - t.roof - t.w * 0.28, size: t.w, haze: t.haze }))
	const windows: Spot[] = []
	const r = rng(12)
	for (const t of towers) {
		const n = Math.max(1, Math.min(3, Math.floor(t.h / (t.w * 0.95))))
		for (let i = 0; i < n; i++) windows.push({ x: t.x + (r() - 0.5) * t.w * 0.3, y: t.base - t.h + t.w * (0.55 + i * 0.95), size: t.w * (t.haze > 0.4 ? 0.14 : 0.19) })
	}
	return { towers, tips, windows }
}

const HAZE = [217, 156, 190]
const veil = (hex: string, t: number) => `rgb(${[1, 3, 5].map((i, k) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - t) + HAZE[k]! * t)).join(",")})`

const window_ = (c: Ctx, x: number, y: number, s: number, haze: number) => {
	glow(c, x, y, s * 3.4, `rgba(255,205,120,${0.42 * (1 - haze)})`, "rgba(255,190,120,0)")
	const arch = (k: number) => {
		c.beginPath()
		c.moveTo(x - s * k, y + s * 1.5 * k)
		c.lineTo(x - s * k, y - s * 0.3)
		c.arc(x, y - s * 0.3, s * k, Math.PI, 0)
		c.lineTo(x + s * k, y + s * 1.5 * k)
		c.closePath()
		c.fill()
	}
	c.fillStyle = veil("#5b3f76", haze)
	arch(1.35)
	c.fillStyle = down(c, y - s * 1.3, y + s * 1.5, [[0, veil("#fff0b8", haze)], [1, veil("#f5a860", haze)]])
	arch(1)
	c.fillStyle = veil("#7a4f70", haze)
	c.fillRect(x - s * 0.09, y - s * 1.2, s * 0.18, s * 2.7)
	c.fillRect(x - s, y + s * 0.15, s * 2, s * 0.17)
}

const tower = (c: Ctx, t: Tower) => {
	const { x, base, w, h, roof, haze } = t, l = x - w / 2, top = base - h
	const stone = across(c, l, l + w, [veil("#f0b9c4", haze), veil("#b691bf", haze), veil("#6f5793", haze)])
	c.fillStyle = stone
	c.fillRect(l, top, w, h + 4)
	// Brick courses.
	c.strokeStyle = veil("#6a4b86", haze)
	c.globalAlpha = 0.28
	c.lineWidth = Math.max(0.6, w * 0.018)
	const course = Math.max(5, w * 0.19)
	for (let y = top + course, k = 0; y < base; y += course, k++) {
		c.beginPath()
		c.moveTo(l, y)
		c.quadraticCurveTo(x, y + w * 0.06, l + w, y)
		c.stroke()
		for (let q = (k % 2) * 0.17 + 0.16; q < 1; q += 0.34) {
			c.beginPath()
			c.moveTo(l + w * q, y)
			c.lineTo(l + w * q, y + course)
			c.stroke()
		}
	}
	c.globalAlpha = 1
	// Corbelled gallery under the roof.
	const gh = w * 0.2
	c.fillStyle = across(c, l - w * 0.12, l + w * 1.12, [veil("#ffd0cc", haze), veil("#c59fc6", haze), veil("#75598f", haze)])
	c.fillRect(l - w * 0.12, top - gh * 0.2, w * 1.24, gh)
	for (let i = 0; i < 6; i++) disc(c, l - w * 0.02 + i * w * 0.208, top + gh * 0.82, w * 0.07, w * 0.11)
	c.fillStyle = veil("#62447f", haze * 0.8)
	for (let i = 0; i < 5; i++) c.fillRect(l - w * 0.05 + i * w * 0.235, top - gh * 0.2, w * 0.07, gh * 0.55)
	// Witch-hat roof with scalloped tiles.
	const ry = top - gh * 0.15, tip = ry - roof, half = w * 0.72
	const shape = () => {
		c.beginPath()
		c.moveTo(x - half, ry)
		c.quadraticCurveTo(x - half * 0.3, ry - roof * 0.26, x, tip)
		c.quadraticCurveTo(x + half * 0.3, ry - roof * 0.26, x + half, ry)
		c.quadraticCurveTo(x, ry + w * 0.16, x - half, ry)
		c.closePath()
	}
	const tones = t.teal ? ["#9cc4d8", "#6680b0", "#3f4a80"] : ["#e68fae", "#a5598f", "#5d3573"]
	shape()
	c.fillStyle = across(c, x - half, x + half, tones.map(k => veil(k, haze)))
	c.fill()
	c.save()
	shape()
	c.clip()
	c.strokeStyle = veil("#3f2660", haze)
	c.globalAlpha = 0.32
	const tile = Math.max(3.5, w * 0.14)
	for (let y = ry, k = 0; y > tip; y -= tile * 0.82, k++) for (let tx = x - half + (k % 2) * tile / 2; tx < x + half; tx += tile) {
		c.beginPath()
		c.arc(tx, y - tile * 0.25, tile / 2, 0.15, Math.PI - 0.15)
		c.stroke()
	}
	c.restore()
	// Gold eaves, pole and ball.
	c.strokeStyle = veil("#f7cd7e", haze)
	c.lineWidth = Math.max(1, w * 0.045)
	c.beginPath()
	c.moveTo(x - half, ry)
	c.quadraticCurveTo(x, ry + w * 0.16, x + half, ry)
	c.stroke()
	c.beginPath()
	c.moveTo(x, tip + 2)
	c.lineTo(x, tip - w * 0.3)
	c.stroke()
	c.fillStyle = veil("#ffe0a0", haze)
	disc(c, x, tip, w * 0.075)
	disc(c, x, tip - w * 0.3, w * 0.045)
}

const cloud = (c: Ctx, r: () => number, x: number, y: number, s: number, top: string, under: string) => {
	for (let i = 0; i < 11; i++) {
		const k = i / 10 - 0.5, cx = x + k * s * 3.2, rr = s * (0.62 - Math.abs(k) * 0.7) * (0.8 + r() * 0.5)
		const g = c.createRadialGradient(cx, y - rr * 0.5, rr * 0.1, cx, y - rr * 0.2, rr * 1.15)
		g.addColorStop(0, top)
		g.addColorStop(0.7, under)
		g.addColorStop(1, "rgba(200,140,190,0)")
		c.fillStyle = g
		disc(c, cx, y - rr * 0.2 + r() * s * 0.08, rr * 1.15, rr * 0.82)
	}
}

/** Dusk sky, moon, hills, and the fairy-tale castle. Drawn in screen pixels; the horizon is `low`. */
export const sky = (c: Ctx, o: { left: number; right: number; up: number; down: number; W: number; low: number; moon: Spot; plan: ReturnType<typeof castlePlan> }): void => {
	const { left, right, up, W, low, moon, plan } = o, r = rng(8), span = right - left
	c.fillStyle = down(c, up, low, [[0, "#3f3773"], [0.35, "#6a539b"], [0.62, "#a873b3"], [0.82, "#e592ab"], [1, "#ffc9a4"]])
	c.fillRect(left, up, span, o.down - up)
	glow(c, W * 0.5, low, W * 0.55, "rgba(255,214,170,.55)", "rgba(255,190,170,0)")
	// Stars, thicker high up.
	for (let i = 0; i < 170; i++) {
		const t = r() ** 1.7, x = left + r() * span, y = up + t * (low - up) * 0.7, s = 0.5 + r() ** 3 * 1.6
		c.fillStyle = `rgba(255,240,255,${(1 - t) * (0.4 + r() * 0.55)})`
		disc(c, x, y, s)
	}
	// Crescent moon.
	const m = moon.size
	glow(c, moon.x, moon.y, m * 3.4, "rgba(255,236,206,.42)", "rgba(255,220,220,0)")
	const el = document.createElement("canvas")
	el.width = el.height = 160
	const k = el.getContext("2d")!
	k.fillStyle = "#fff0cc"
	disc(k, 80, 80, 70)
	k.globalCompositeOperation = "destination-out"
	disc(k, 108, 62, 62)
	c.save()
	c.translate(moon.x, moon.y)
	c.rotate(-0.12)
	c.drawImage(el, -m * 1.14, -m * 1.14, m * 2.28, m * 2.28)
	c.restore()
	// Long evening clouds.
	const cs = Math.max(14, Math.min(46, (low - up) * 0.09))
	for (const [x, y, k2] of [[0.06, 0.3, 1], [0.46, 0.52, 0.8], [0.7, 0.24, 0.7], [0.98, 0.46, 1.1], [0.33, 0.7, 1.2], [0.67, 0.76, 1.1]] as const)
		cloud(c, r, W * x, low * y, cs * k2, "rgba(255,206,212,.62)", "rgba(178,112,176,.42)")
	// Misty mountains.
	for (let k2 = 0; k2 < 3; k2++) {
		const amp = low * (0.13 - k2 * 0.025), y0 = low * (0.72 + k2 * 0.1)
		c.fillStyle = ["#c58ab8", "#a474ab", "#83609c"][k2]!
		c.beginPath()
		c.moveTo(left, o.down)
		for (let x = left; x <= right + 8; x += span / 90) c.lineTo(x, y0 - Math.abs(Math.sin(x / W * (4.2 + k2 * 2.3) + k2 * 1.9)) * amp + Math.sin(x / W * 19 + k2) * amp * 0.12)
		c.lineTo(right, o.down)
		c.fill()
		c.fillStyle = down(c, y0 - amp * 0.6, y0 + amp, [[0, "rgba(255,190,190,0)"], [0.6, "rgba(245,170,190,.4)"], [1, "rgba(245,170,190,0)"]])
		c.fillRect(left, y0 - amp * 0.6, span, amp * 1.6)
	}
	// Walls joining the towers of each cluster, then the towers.
	for (const [a, b] of [[3, 8], [8, plan.towers.length]] as const) {
		const set = plan.towers.slice(a, b), x0 = Math.min(...set.map(t => t.x)), x1 = Math.max(...set.map(t => t.x))
		const u = set[set.length - 1]!.w, base = set[0]!.base, y = base - u * 1.15
		c.fillStyle = down(c, y, base, [[0, "#a582b6"], [1, "#7c5f9b"]])
		c.fillRect(x0, y, x1 - x0, base - y + 4)
		for (let x = x0; x < x1; x += u * 0.3) c.fillRect(x, y - u * 0.16, u * 0.17, u * 0.18)
		c.fillStyle = "#5b3f76"
		for (let x = x0 + u * 0.5; x < x1; x += u * 0.62) {
			disc(c, x, y + u * 0.55, u * 0.09)
			c.fillRect(x - u * 0.09, y + u * 0.55, u * 0.18, u * 0.3)
		}
	}
	for (const t of plan.towers) tower(c, t)
	let i = 0
	for (const w of plan.windows) window_(c, w.x, w.y, w.size, plan.towers[0]!.x && i++ < 6 ? 0.45 : 0.05)
	// Clouds drifting round the feet of the castle.
	for (const [x, k2] of [[0.02, 1.3], [0.3, 1], [0.52, 0.9], [0.68, 1.1], [0.97, 1.3]] as const)
		cloud(c, r, W * x, low * 0.97, cs * 1.25 * k2, "rgba(255,202,205,.8)", "rgba(196,128,182,.6)")
}

// ---------------------------------------------------------------- roses and stone

const rose = (c: Ctx, r: () => number, x: number, y: number, s: number) => {
	const [deep, mid, pale] = r() < 0.65 ? ["#a53c6c", "#d9668f", "#f7a9bd"] : ["#c96f7d", "#eda1a6", "#ffd9cf"]
	c.fillStyle = "rgba(40,16,50,.28)"
	disc(c, x + s * 0.16, y + s * 0.22, s)
	c.fillStyle = deep!
	for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + r(); disc(c, x + Math.cos(a) * s * 0.48, y + Math.sin(a) * s * 0.48, s * 0.55) }
	c.fillStyle = mid!
	for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + 0.6; disc(c, x + Math.cos(a) * s * 0.36, y + Math.sin(a) * s * 0.36 - s * 0.06, s * 0.44) }
	c.fillStyle = deep!
	disc(c, x, y - s * 0.06, s * 0.42)
	c.strokeStyle = pale!
	c.lineCap = "round"
	c.lineWidth = s * 0.13
	for (const [k, a] of [[0.55, 2.6], [0.36, 5.4], [0.19, 1.3]] as const) {
		c.beginPath()
		c.arc(x, y - s * 0.06, s * k, a, a + 3.4)
		c.stroke()
	}
}
const leaf = (c: Ctx, x: number, y: number, s: number, a: number, col: string) => {
	c.save()
	c.translate(x, y)
	c.rotate(a)
	c.fillStyle = col
	c.beginPath()
	c.moveTo(0, 0)
	c.quadraticCurveTo(s * 0.7, -s * 0.66, s * 1.5, 0)
	c.quadraticCurveTo(s * 0.7, s * 0.66, 0, 0)
	c.fill()
	c.strokeStyle = "rgba(220,255,220,.22)"
	c.lineWidth = s * 0.08
	c.beginPath()
	c.moveTo(s * 0.15, 0)
	c.lineTo(s * 1.2, 0)
	c.stroke()
	c.restore()
}
/** A climbing vine along `pts`, leafy, with roses here and there. */
const vine = (c: Ctx, r: () => number, pts: [number, number][], s: number, bloom = 0.34) => {
	c.strokeStyle = "#33503f"
	c.lineCap = c.lineJoin = "round"
	c.lineWidth = s * 0.28
	c.beginPath()
	pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
	c.stroke()
	for (const [x, y] of pts) for (let j = 0; j < 4; j++)
		leaf(c, x + (r() - 0.5) * s * 1.4, y + (r() - 0.5) * s * 1.4, s * (0.42 + r() * 0.3), r() * TAU, ["#2f5446", "#41705a", "#5d8a66", "#35604f"][(r() * 4) | 0]!)
	for (const [x, y] of pts) if (r() < bloom) rose(c, r, x + (r() - 0.5) * s, y + (r() - 0.5) * s, s * (0.42 + r() * 0.36))
}

/**
 * The left arch: pillar, springing voussoirs and roses. Drawn in screen pixels with the screen
 * edge at x = 0; everything left of it is wall, which shows if the view zooms out.
 */
export const arch = (c: Ctx, o: { pad: number; up: number; col: number; reach: number; spring: number; foot: number }): void => {
	const { pad, up, col, reach, spring, foot } = o, r = rng(31)
	const stone = across(c, 0, col, ["#8c6f9f", "#e3c3d6", "#b797bf", "#705689"])
	// Wall outside the picture.
	c.fillStyle = "#6a5084"
	c.fillRect(-pad, up, pad + 1, foot - up)
	// Voussoirs: a band from the capital curving up and out of the top of the picture.
	const ax = reach, ay = spring + col * 1.05, n = 11, thick = col * 0.78
	const at = (a: number, k: number): [number, number] => [reach - Math.cos(a) * (ax - k), spring - Math.sin(a) * (ay - k)]
	for (let i = 0; i < n; i++) {
		const a = (i / n) * Math.PI / 2, b = ((i + 1) / n) * Math.PI / 2
		c.beginPath()
		c.moveTo(...at(a, 0))
		c.lineTo(...at(b, 0))
		c.lineTo(...at(b, thick))
		c.lineTo(...at(a, thick))
		c.closePath()
		c.fillStyle = ["#ecd0d8", "#d2b2cf", "#f6dcda"][i % 3]!
		c.fill()
		c.strokeStyle = "rgba(72,42,96,.7)"
		c.lineWidth = Math.max(1, col * 0.055)
		c.stroke()
	}
	// Spandrel above the arch, and a lit inner edge.
	// Fades out towards the crown, which is off the top of the picture, so no end shows.
	c.fillStyle = across(c, 0, reach, ["#6a5084", "rgba(106,80,132,.9)", "rgba(106,80,132,0)"])
	c.beginPath()
	c.moveTo(-pad, up)
	c.lineTo(reach, up)
	for (let a = Math.PI / 2; a >= -0.001; a -= Math.PI / 40) c.lineTo(...at(a, 0))
	c.lineTo(-pad, spring)
	c.fill()
	c.strokeStyle = "rgba(255,214,190,.65)"
	c.lineWidth = Math.max(1.2, col * 0.07)
	c.beginPath()
	for (let a = 0; a <= Math.PI / 2 + 0.001; a += Math.PI / 40) c.lineTo(...at(a, thick))
	c.stroke()
	// Pillar with flutes, capital and base.
	c.fillStyle = stone
	c.fillRect(0, spring, col * 0.86, foot - spring)
	c.fillStyle = "rgba(70,40,100,.2)"
	for (const k of [0.2, 0.4, 0.6]) c.fillRect(col * k, spring, col * 0.06, foot - spring)
	for (const [y, h] of [[spring - col * 0.12, col * 0.22], [spring + col * 0.1, col * 0.16], [foot - col * 0.55, col * 0.55]] as const) {
		c.fillStyle = across(c, 0, col * 1.1, ["#9c7dab", "#f6d8de", "#bd9cc4", "#6d5287"])
		c.beginPath()
		c.roundRect(-col * 0.08, y, col * 1.12, h, h * 0.35)
		c.fill()
		c.fillStyle = "#e9bd7c"
		c.fillRect(-col * 0.08, y + h * 0.72, col * 1.12, Math.max(1, h * 0.12))
	}
	// Roses: up the pillar in a twist, along the arch, and a spray hanging from the crown.
	const s = col * 0.42
	const climb: [number, number][] = []
	for (let y = foot - col * 0.3; y > spring; y -= s * 0.8) climb.push([col * (0.42 + 0.42 * Math.sin(y / (col * 0.9))), y])
	vine(c, r, climb, s * 0.9, 0.3)
	const along: [number, number][] = []
	for (let a = 0; a <= Math.PI / 2 + 0.001; a += Math.PI / 30) {
		const [x, y] = at(a, thick * (0.45 + 0.4 * Math.sin(a * 9)))
		along.push([x, y])
	}
	vine(c, r, along, s * 1.12, 0.46)
	for (const [f, len] of [[0.62, 2.6], [0.36, 1.7]] as const) {
		const [x, y] = at((Math.PI / 2) * f, thick)
		const hang: [number, number][] = []
		for (let i = 0; i < len * 3; i++) hang.push([x + Math.sin(i * 0.8) * s * 0.3, y + i * s * 0.48])
		vine(c, r, hang, s * 0.72, 0.28)
	}
	for (const [x, y, k] of [[col * 0.5, spring - col * 0.2, 1.25], [col * 1.05, spring - col * 0.65, 0.9], [col * 0.15, spring + col * 0.35, 0.8]] as const) rose(c, r, x, y, s * k)
}

/** Marble terrace, the table's shadow and the balustrade. Screen pixels; the rail stands from `top` to `foot`. */
export const balcony = (c: Ctx, o: { left: number; right: number; down: number; W: number; cx: number; top: number; foot: number; shadow: { x: number; y: number; rx: number; ry: number } }): void => {
	const { left, right, W, cx, top, foot, shadow } = o, r = rng(17), rail = foot - top
	c.fillStyle = down(c, foot, o.down, [[0, "#b383ac"], [0.12, "#8c628f"], [0.5, "#5d4070"], [1, "#35234a"]])
	c.fillRect(left, foot - 2, right - left, o.down - foot + 2)
	// Checkered marble running to a vanishing point.
	const vy = foot - rail * 3.2
	const rows: number[] = [foot]
	for (let y = foot, h = rail * 0.3; y < o.down; h *= 1.2) rows.push(y += h)
	const tile = rail * 0.95
	const edge = (i: number, y: number) => cx + i * tile * ((y - vy) / (foot - vy))
	const half = Math.ceil((right - left) / 2 / tile) + 1
	for (let j = 0; j + 1 < rows.length; j++) for (let i = -half; i < half; i++) {
		const a = rows[j]!, b = rows[j + 1]!
		c.beginPath()
		c.moveTo(edge(i, a), a)
		c.lineTo(edge(i + 1, a), a)
		c.lineTo(edge(i + 1, b), b)
		c.lineTo(edge(i, b), b)
		c.closePath()
		c.fillStyle = (i + j) & 1 ? "rgba(255,212,224,.13)" : "rgba(50,24,80,.14)"
		c.fill()
		c.strokeStyle = "rgba(255,213,170,.16)"
		c.lineWidth = 1
		c.stroke()
		if (r() < 0.3) {
			c.strokeStyle = "rgba(255,230,240,.12)"
			c.beginPath()
			c.moveTo(edge(i + r(), a), a)
			c.quadraticCurveTo(edge(i + r(), (a + b) / 2), (a + b) / 2, edge(i + r(), b), b)
			c.stroke()
		}
	}
	c.save()
	c.translate(shadow.x, shadow.y)
	c.scale(shadow.rx, shadow.ry)
	glow(c, 0, 0, 1, "rgba(24,8,40,.75)", "rgba(24,8,40,0)")
	c.restore()
	// Shadow of the rail on the floor.
	c.fillStyle = down(c, foot, foot + rail * 0.4, [[0, "rgba(40,16,62,.5)"], [1, "rgba(40,16,62,0)"]])
	c.fillRect(left, foot, right - left, rail * 0.4)

	const bar = (y: number, h: number) => {
		c.fillStyle = down(c, y, y + h, [[0, "#ffdfdc"], [0.3, "#d5b2cf"], [1, "#806097"]])
		c.beginPath()
		c.roundRect(left, y, right - left, h, h * 0.3)
		c.fill()
	}
	const gap = rail * 0.46, bh = rail * 0.66, by = top + rail * 0.19
	for (let x = cx % gap - gap * Math.ceil((cx - left) / gap); x < right; x += gap) {
		// A turned baluster: narrow neck, round belly.
		c.fillStyle = across(c, x - gap * 0.3, x + gap * 0.3, ["#d9b4cd", "#f3d3da", "#a685b2", "#6c508a"])
		c.beginPath()
		c.moveTo(x - gap * 0.2, by)
		for (const s of [1, -1]) {
			const p: [number, number][] = [[0.2, 0], [0.1, 0.16], [0.11, 0.34], [0.3, 0.68], [0.27, 0.82], [0.13, 0.9], [0.26, 1]]
			for (const [w, t] of s > 0 ? p : [...p].reverse()) c.lineTo(x - s * gap * w, by + bh * t)
		}
		c.closePath()
		c.fill()
		c.fillStyle = "rgba(233,190,125,.85)"
		c.fillRect(x - gap * 0.15, by + bh * 0.17, gap * 0.3, Math.max(1, bh * 0.045))
	}
	bar(top, rail * 0.21)
	bar(foot - rail * 0.17, rail * 0.2)
	c.fillStyle = "#e9bd7c"
	c.fillRect(left, top + rail * 0.15, right - left, Math.max(1, rail * 0.03))
	// Piers with gold orbs, near the sides only, and roses twined between them.
	const s = rail * 0.22
	for (const x of [W * 0.035, W * 0.3, W * 0.7, W * 0.965, -W * 0.14, W * 1.14]) {
		const pw = rail * 0.46
		c.fillStyle = across(c, x - pw / 2, x + pw / 2, ["#e6c2d4", "#c09ec5", "#6d518a"])
		c.fillRect(x - pw / 2, top - rail * 0.06, pw, rail * 1.1)
		c.fillStyle = "rgba(70,40,100,.22)"
		c.fillRect(x - pw * 0.22, top + rail * 0.3, pw * 0.44, rail * 0.52)
		bar_(c, x, top - rail * 0.13, pw * 1.3, rail * 0.13)
		const oy = top - rail * 0.3, or = rail * 0.17
		const g = c.createRadialGradient(x - or * 0.35, oy - or * 0.4, or * 0.1, x, oy, or)
		g.addColorStop(0, "#fff0c4")
		g.addColorStop(0.45, "#e5b46c")
		g.addColorStop(1, "#8a5a58")
		c.fillStyle = g
		disc(c, x, oy, or)
	}
	for (const [a, b] of [[-0.14, 0.035], [0.035, 0.3], [0.7, 0.965], [0.965, 1.14]] as const) {
		const pts: [number, number][] = []
		const n = Math.max(3, Math.round(((b - a) * W) / (s * 1.05)))
		for (let i = 0; i <= n; i++) pts.push([W * (a + ((b - a) * i) / n), top + rail * 0.1 + Math.sin((i / n) * Math.PI) * rail * 0.24])
		vine(c, r, pts, s, 0.24)
	}
}
const bar_ = (c: Ctx, x: number, y: number, w: number, h: number) => {
	c.fillStyle = across(c, x - w / 2, x + w / 2, ["#ffe0dc", "#cfadcc", "#765a92"])
	c.beginPath()
	c.roundRect(x - w / 2, y, w, h, h * 0.3)
	c.fill()
}

// ---------------------------------------------------------------- table cloth

/** Royal cloth for the whole table top; the canvas spans x = ±rx, z = cz ± rz. */
export const cloth = (c: Ctx, W: number, H: number, o: { rx: number; rz: number; cz: number; matX: number }): void => {
	const { rx, rz, cz, matX } = o, r = rng(53)
	const ux = W / (2 * rx), uz = H / (2 * rz)
	// From here on, draw in world units with the table centre at 0,0.
	c.scale(ux, uz)
	c.translate(rx, rz)
	const ring = (k: number, width: number, style: string, dash?: number[]) => {
		c.strokeStyle = style
		c.lineWidth = width
		c.setLineDash(dash ?? [])
		c.beginPath()
		c.ellipse(0, 0, rx * k, rz * k, 0, 0, TAU)
		c.stroke()
		c.setLineDash([])
	}
	c.fillStyle = "#6b2d58"
	c.fillRect(-rx, -rz, rx * 2, rz * 2)
	// Damask: repeating four-petal flowers, barely there.
	for (let j = -12; j <= 12; j++) for (let i = -14; i <= 14; i++) {
		const x = (i + (j & 1) * 0.5) * 0.5, y = j * 0.36
		c.fillStyle = "rgba(255,190,215,.075)"
		for (const a of [0, 1, 2, 3]) disc(c, x + Math.cos(a * Math.PI / 2) * 0.07, y + Math.sin(a * Math.PI / 2) * 0.07, 0.07, 0.033, a * Math.PI / 2)
		c.fillStyle = "rgba(40,8,50,.16)"
		disc(c, x, y, 0.028)
		disc(c, x + 0.25, y + 0.18, 0.018)
	}
	// Wide embroidered border.
	ring(0.885, rz * 0.15, "#4a2462")
	ring(0.962, 0.04, "#d9a866")
	ring(0.808, 0.04, "#d9a866")
	ring(0.945, 0.018, "rgba(255,218,150,.55)", [0.04, 0.07])
	ring(0.826, 0.018, "rgba(255,218,150,.55)", [0.04, 0.07])
	const n = 40
	for (let i = 0; i < n; i++) {
		const a = (i / n) * TAU, x = Math.cos(a) * rx * 0.885, y = Math.sin(a) * rz * 0.885
		const t = Math.atan2(Math.cos(a) * rz, -Math.sin(a) * rx)
		c.save()
		c.translate(x, y)
		c.rotate(t)
		c.strokeStyle = "rgba(226,178,108,.8)"
		c.lineWidth = 0.022
		c.lineCap = "round"
		for (const s of [-1, 1]) {
			c.beginPath()
			c.moveTo(0, 0)
			c.bezierCurveTo(s * 0.08, -0.12, s * 0.2, -0.08, s * 0.16, -0.01)
			c.bezierCurveTo(s * 0.13, 0.04, s * 0.09, 0, s * 0.11, -0.025)
			c.stroke()
		}
		c.fillStyle = i % 2 ? "#d9a866" : "#e793ab"
		disc(c, 0, 0.055, 0.035)
		c.restore()
	}
	// The velvet rug where cards land: calm, with gold trim and a faint star.
	c.translate(matX, -cz)
	const mx = 2.18, mz = 1.6
	const oval = (k: number, fill: string) => { c.fillStyle = fill; disc(c, 0, 0, mx * k, mz * k) }
	c.fillStyle = "rgba(30,4,36,.45)"
	disc(c, 0.04, 0.07, mx * 1.02, mz * 1.03)
	for (let i = 0; i < 44; i++) {
		const a = (i / 44) * TAU
		c.fillStyle = "#c2925c"
		disc(c, Math.cos(a) * mx * 0.985, Math.sin(a) * mz * 0.985, 0.085)
	}
	oval(0.98, "#c99b62")
	oval(0.945, "#4b4079")
	oval(0.83, "#d3a86e")
	oval(0.808, "#54487f")
	oval(0.7, "#8a6f98")
	oval(0.685, "#584b82")
	for (let i = 0; i < 32; i++) {
		const a = (i / 32) * TAU, x = Math.cos(a) * mx * 0.89, y = Math.sin(a) * mz * 0.89
		c.save()
		c.translate(x, y)
		c.fillStyle = "rgba(242,205,140,.8)"
		if (i % 2) disc(c, 0, 0, 0.026)
		else {
			c.beginPath()
			for (let k = 0; k < 8; k++) c.lineTo(Math.cos(k * TAU / 8) * (k % 2 ? 0.022 : 0.07), Math.sin(k * TAU / 8) * (k % 2 ? 0.022 : 0.07))
			c.fill()
		}
		c.restore()
	}
	c.fillStyle = "rgba(196,170,222,.13)"
	c.beginPath()
	for (let k = 0; k < 16; k++) c.lineTo(Math.cos(k * TAU / 16) * mx * (k % 2 ? 0.25 : 0.66), Math.sin(k * TAU / 16) * mz * (k % 2 ? 0.25 : 0.66))
	c.fill()
	c.translate(-matX, cz)
	// Velvet nap.
	for (let i = 0; i < 9000; i++) {
		c.fillStyle = r() < 0.5 ? "rgba(255,210,235,.07)" : "rgba(20,0,30,.1)"
		c.fillRect((r() * 2 - 1) * rx, (r() * 2 - 1) * rz, 0.014, 0.02)
	}
}

// ---------------------------------------------------------------- candle and dragon

/** Atlas: a floating candle on the left half, its flame on the right. */
export const candle = (c: Ctx): void => {
	// 128 x 192
	c.fillStyle = across(c, 14, 50, ["#ffe9d2", "#fff6e6", "#e5b9c0", "#a981a8"])
	c.beginPath()
	c.roundRect(14, 40, 36, 142, [8, 8, 14, 14])
	c.fill()
	c.fillStyle = "#fff8e8"
	disc(c, 32, 42, 18, 6)
	for (const [x, l] of [[18, 34], [31, 14], [45, 52]] as const) {
		c.beginPath()
		c.roundRect(x - 4, 42, 8, l, 4)
		c.fill()
	}
	c.fillStyle = "#d9a866"
	disc(c, 32, 181, 24, 9)
	c.fillStyle = "#f6d59a"
	disc(c, 32, 177, 22, 6)
	c.strokeStyle = "#4a2a3a"
	c.lineWidth = 4
	c.beginPath()
	c.moveTo(32, 42)
	c.lineTo(32, 30)
	c.stroke()
	const flame = (s: number, col: string) => {
		c.fillStyle = col
		c.beginPath()
		c.moveTo(96, 92 - 76 * s)
		c.bezierCurveTo(96 + 40 * s, 92 - 30 * s, 96 + 26 * s, 96, 96, 96)
		c.bezierCurveTo(96 - 26 * s, 96, 96 - 40 * s, 92 - 30 * s, 96, 92 - 76 * s)
		c.fill()
	}
	flame(1, "#ffab4a")
	flame(0.74, "#ffd465")
	flame(0.42, "#fff8d8")
}

/** Atlas, 512 x 256: the dragon facing right in 0..320, one wing (root at its lower left) in 320..512. */
export const dragon = (c: Ctx): void => {
	const body = "#69b9a6", deep = "#3f8b89", cream = "#f8e2b4", pink = "#ee8fae"
	const line = "#2f5f70"
	c.lineJoin = c.lineCap = "round"
	const fillStroke = (fill: string | CanvasGradient) => {
		c.fillStyle = fill
		c.fill()
		c.strokeStyle = line
		c.lineWidth = 4
		c.stroke()
	}
	// Tail with a heart tip.
	c.beginPath()
	c.moveTo(150, 138)
	c.bezierCurveTo(100, 128, 84, 190, 34, 150)
	c.bezierCurveTo(70, 222, 122, 204, 165, 184)
	c.closePath()
	fillStroke(body)
	c.beginPath()
	c.moveTo(38, 160)
	c.bezierCurveTo(2, 156, 6, 112, 30, 128)
	c.bezierCurveTo(36, 102, 72, 126, 38, 160)
	fillStroke(pink)
	// Back spikes.
	for (const [x, y, s] of [[136, 126, 17], [166, 115, 20], [196, 108, 18], [210, 62, 17], [224, 40, 15]] as const) {
		c.beginPath()
		c.moveTo(x - s * 0.8, y + s * 0.5)
		c.quadraticCurveTo(x - s * 0.5, y - s, x + s * 0.2, y - s * 0.9)
		c.quadraticCurveTo(x + s * 0.3, y, x + s, y + s * 0.3)
		fillStroke(pink)
	}
	// Feet, body and belly.
	for (const x of [158, 212]) { c.beginPath(); c.ellipse(x, 204, 17, 22, 0.35, 0, TAU); fillStroke(deep) }
	const g = c.createLinearGradient(0, 110, 0, 210)
	g.addColorStop(0, "#8ed3b8")
	g.addColorStop(1, deep)
	c.beginPath()
	c.ellipse(184, 160, 68, 49, -0.12, 0, TAU)
	fillStroke(g)
	c.beginPath()
	c.ellipse(204, 174, 40, 29, -0.3, 0, TAU)
	c.fillStyle = cream
	c.fill()
	c.strokeStyle = "rgba(190,140,90,.55)"
	c.lineWidth = 3
	for (const y of [163, 177, 191]) { c.beginPath(); c.moveTo(174, y - 4); c.quadraticCurveTo(206, y + 8, 236, y - 10); c.stroke() }
	// Little arm.
	c.beginPath()
	c.ellipse(236, 152, 21, 10, 0.5, 0, TAU)
	fillStroke(body)
	// Horns, head, snout.
	for (const [x, y] of [[228, 46], [262, 40]] as const) {
		c.beginPath()
		c.moveTo(x - 10, y + 12)
		c.quadraticCurveTo(x - 14, y - 26, x - 24, y - 30)
		c.quadraticCurveTo(x + 8, y - 26, x + 12, y + 8)
		fillStroke(cream)
	}
	const h = c.createRadialGradient(236, 66, 10, 250, 96, 70)
	h.addColorStop(0, "#9bdcc0")
	h.addColorStop(1, body)
	c.beginPath()
	c.ellipse(250, 88, 49, 46, 0, 0, TAU)
	fillStroke(h)
	c.beginPath()
	c.ellipse(286, 105, 30, 23, 0.1, 0, TAU)
	fillStroke(h)
	// Cheek, eye, nostril, smile.
	c.fillStyle = "rgba(245,130,160,.6)"
	disc(c, 244, 110, 13, 9)
	c.fillStyle = "#fff"
	disc(c, 258, 80, 15, 18)
	c.fillStyle = "#2c2347"
	disc(c, 262, 82, 10, 13)
	c.fillStyle = "#fff"
	disc(c, 266, 76, 4.5)
	disc(c, 258, 89, 2.2)
	c.fillStyle = line
	disc(c, 303, 97, 3.4)
	c.strokeStyle = line
	c.lineWidth = 4
	c.beginPath()
	c.moveTo(268, 116)
	c.quadraticCurveTo(286, 128, 304, 112)
	c.stroke()
	// Wing: a scalloped bat wing rooted at (336, 214).
	c.beginPath()
	c.moveTo(336, 214)
	c.quadraticCurveTo(336, 70, 500, 22)
	c.quadraticCurveTo(478, 70, 486, 108)
	c.quadraticCurveTo(446, 100, 440, 156)
	c.quadraticCurveTo(402, 140, 390, 196)
	c.quadraticCurveTo(366, 178, 336, 214)
	const w = c.createLinearGradient(340, 40, 450, 200)
	w.addColorStop(0, "#f7b6c8")
	w.addColorStop(1, "#b487c4")
	fillStroke(w)
	c.strokeStyle = deep
	c.lineWidth = 7
	for (const [x, y, qx, qy] of [[496, 26, 370, 86], [483, 106, 390, 110], [438, 154, 376, 140]] as const) {
		c.beginPath()
		c.moveTo(336, 212)
		c.quadraticCurveTo(qx, qy, x, y)
		c.stroke()
	}
}
