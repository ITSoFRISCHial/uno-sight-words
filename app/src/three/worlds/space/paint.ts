import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from "three"

/** Storybook cosmos from 2D canvas brushes. Seeded, so space is the same every visit. */
type Ctx = CanvasRenderingContext2D
export const rng = (seed: number) => () => {
	seed = (seed + 0x6d2b79f5) | 0
	let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const TAU = Math.PI * 2

export const paint = (w: number, h: number, draw: (c: Ctx, w: number, h: number) => void, repeat = false): CanvasTexture => {
	const el = document.createElement("canvas")
	el.width = Math.max(2, Math.round(w))
	el.height = Math.max(2, Math.round(h))
	draw(el.getContext("2d")!, el.width, el.height)
	const t = new CanvasTexture(el)
	t.colorSpace = SRGBColorSpace
	t.anisotropy = 4
	if (repeat) t.wrapS = t.wrapT = RepeatWrapping
	return t
}

const circle = (c: Ctx, x: number, y: number, r: number, fill?: string | CanvasGradient) => {
	c.beginPath()
	c.arc(x, y, r, 0, TAU)
	if (fill) { c.fillStyle = fill; c.fill() }
}
/** Soft elliptical puff. `rgb` is "r,g,b". */
const puff = (c: Ctx, x: number, y: number, rx: number, ry: number, rgb: string, a: number, tilt = 0) => {
	c.save()
	c.translate(x, y)
	c.rotate(tilt)
	c.scale(rx, ry)
	const g = c.createRadialGradient(0, 0, 0, 0, 0, 1)
	g.addColorStop(0, `rgba(${rgb},${a})`)
	g.addColorStop(0.55, `rgba(${rgb},${a * 0.5})`)
	g.addColorStop(1, `rgba(${rgb},0)`)
	c.fillStyle = g
	c.fillRect(-1, -1, 2, 2)
	c.restore()
}
const sparkle = (c: Ctx, x: number, y: number, s: number, color: string) => {
	c.fillStyle = color
	c.beginPath()
	c.moveTo(x, y - s)
	c.quadraticCurveTo(x, y, x + s, y)
	c.quadraticCurveTo(x, y, x, y + s)
	c.quadraticCurveTo(x, y, x - s, y)
	c.quadraticCurveTo(x, y, x, y - s)
	c.fill()
}

/** Sky in screen pixels: W by H is the normal view, `hy` the moon's horizon. Painted well past the edges. */
export const sky = (c: Ctx, W: number, H: number, hy: number): void => {
	const r = rng(12), u = Math.max(W, 700)
	const g = c.createLinearGradient(0, -H * 0.2, 0, hy + 30)
	g.addColorStop(0, "#1c1c52")
	g.addColorStop(0.45, "#35296f")
	g.addColorStop(0.75, "#62428c")
	g.addColorStop(0.92, "#a8649a")
	g.addColorStop(1, "#e59a90")
	c.fillStyle = g
	c.fillRect(-W, -H, W * 3, H * 3)
	// Nebula: a ribbon of violet, teal and rose clouds sweeping across.
	const tones = ["143,82,190", "55,160,170", "208,104,170", "80,105,205", "90,200,190"]
	for (let i = 0; i < 90; i++) {
		const t = r(), x = -W * 0.2 + t * W * 1.4
		const y = hy * (0.95 - t * 0.75) + Math.sin(t * 7) * hy * 0.18 + (r() - 0.5) * hy * 0.55
		const s = u * (0.025 + r() * r() * 0.1)
		const k = Math.floor(t * 3 + r() * 2) % tones.length
		puff(c, x, y, s * 1.6, s * 0.7, tones[k]!, 0.12 + r() * 0.2, -0.3 + (r() - 0.5) * 0.6)
	}
	for (let i = 0; i < 24; i++) puff(c, r() * W, hy * (0.1 + r() * 0.7), u * 0.012 + r() * u * 0.03, u * 0.006 + r() * u * 0.012, "255,214,235", 0.12, -0.35)
	// Dusty dark lanes give the clouds shape.
	for (let i = 0; i < 16; i++) puff(c, r() * W, hy * r() * 0.8, u * (0.03 + r() * 0.07), u * 0.012, "26,20,74", 0.28, -0.3)
	for (let i = 0; i < 520; i++) {
		const x = -W * 0.3 + r() * W * 1.6, y = -H * 0.25 + r() * (hy + H * 0.25)
		c.globalAlpha = 0.2 + r() * 0.55
		circle(c, x, y, 0.35 + r() * r() * 1.1, r() < 0.2 ? "#ffe2b8" : "#dfe6ff")
	}
	c.globalAlpha = 0.7
	for (let i = 0; i < 16; i++) sparkle(c, r() * W, r() * hy * 0.85, 2.5 + r() * 4, r() < 0.4 ? "#ffe9c0" : "#e4ecff")
	c.globalAlpha = 1
	// A little far galaxy.
	const gx = W * 0.64, gy = hy * 0.32, gs = Math.min(70, u * 0.045)
	puff(c, gx, gy, gs, gs * 0.36, "255,220,245", 0.55, -0.45)
	for (let arm = 0; arm < 2; arm++) for (let i = 0; i < 60; i++) {
		const t = i / 60, a = t * 4.2 + arm * Math.PI, d = gs * (0.12 + t * 1.05)
		const x = Math.cos(a) * d + (r() - 0.5) * 4, y = Math.sin(a) * d * 0.4 + (r() - 0.5) * 3
		c.globalAlpha = (1 - t) * 0.8
		circle(c, gx + x * 0.9 + y * 0.45, gy - x * 0.45 + y * 0.9, 0.5 + r(), "#fff0fa")
	}
	c.globalAlpha = 1
	// Warm glow along the horizon.
	puff(c, W * 0.5, hy + 8, W * 0.75, Math.max(30, hy * 0.35), "255,200,160", 0.5)
}

const sphereShade = (c: Ctx, x: number, y: number, R: number) => {
	const g = c.createRadialGradient(x - R * 0.42, y - R * 0.46, R * 0.1, x - R * 0.1, y - R * 0.1, R * 1.25)
	g.addColorStop(0, "rgba(255,250,230,.42)")
	g.addColorStop(0.35, "rgba(255,240,220,0)")
	g.addColorStop(0.68, "rgba(55,28,100,.28)")
	g.addColorStop(1, "rgba(30,16,70,.72)")
	circle(c, x, y, R, g)
}
const halo = (c: Ctx, x: number, y: number, R: number, rgb: string) => {
	const g = c.createRadialGradient(x, y, R * 0.92, x, y, R * 1.35)
	g.addColorStop(0, `rgba(${rgb},.45)`)
	g.addColorStop(1, `rgba(${rgb},0)`)
	circle(c, x, y, R * 1.35, g)
}

/** Peach and coral giant with a tilted ring. Canvas is 2:1.4; the planet is centred. */
export const ringed = (c: Ctx, W: number, H: number): void => {
	const r = rng(31), x = W / 2, y = H / 2, R = H * 0.34
	const rings = (front: boolean) => {
		c.save()
		c.translate(x, y)
		c.rotate(-0.34)
		const bands: [number, number, string][] = [[1.34, 0.11, "rgba(214,170,232,.55)"], [1.5, 0.15, "#f2cf9f"], [1.66, 0.09, "#d99ab4"], [1.8, 0.07, "rgba(150,205,225,.8)"]]
		for (const [k, w, col] of bands) {
			c.strokeStyle = col
			c.lineWidth = R * w
			c.beginPath()
			c.ellipse(0, 0, R * k, R * k * 0.3, 0, front ? 0 : Math.PI, front ? Math.PI : TAU)
			c.stroke()
		}
		c.restore()
	}
	halo(c, x, y, R, "255,180,190")
	rings(false)
	c.save()
	circle(c, x, y, R)
	c.clip()
	c.fillStyle = "#e79a80"
	c.fillRect(0, 0, W, H)
	const cols = ["#f4c08f", "#d9788a", "#f9d9ac", "#c96f92", "#eda37f", "#b7689c"]
	c.translate(x, y)
	c.rotate(-0.3)
	for (let i = 0; i < 11; i++) {
		const by = -R + (i / 11) * R * 2.1, h = R * (0.08 + r() * 0.14)
		c.fillStyle = cols[i % cols.length]!
		c.globalAlpha = 0.85
		c.beginPath()
		c.moveTo(-R * 1.2, by)
		c.bezierCurveTo(-R * 0.4, by + R * 0.2, R * 0.4, by - R * 0.02, R * 1.2, by + R * 0.1)
		c.lineTo(R * 1.2, by + R * 0.1 + h)
		c.bezierCurveTo(R * 0.4, by + h + R * 0.04, -R * 0.4, by + h + R * 0.24, -R * 1.2, by + h)
		c.fill()
	}
	c.globalAlpha = 0.9
	c.fillStyle = "#b9557a"
	c.beginPath()
	c.ellipse(R * 0.24, R * 0.3, R * 0.2, R * 0.11, 0.1, 0, TAU)
	c.fill()
	c.strokeStyle = "#f9d9ac"
	c.lineWidth = R * 0.03
	c.beginPath()
	c.ellipse(R * 0.24, R * 0.3, R * 0.12, R * 0.055, 0.1, 0, 5)
	c.stroke()
	c.globalAlpha = 1
	c.restore()
	sphereShade(c, x, y, R)
	rings(true)
}

/** A blue home planet with soft green lands and swirls of cloud. */
export const earth = (c: Ctx, W: number, H: number): void => {
	const r = rng(8), x = W / 2, y = H / 2, R = W * 0.36
	halo(c, x, y, R, "130,215,255")
	c.save()
	circle(c, x, y, R)
	c.clip()
	c.fillStyle = "#3f8fd0"
	c.fillRect(0, 0, W, H)
	for (const [cx, cy, s] of [[-0.35, -0.3, 0.42], [0.35, 0.18, 0.48], [-0.28, 0.55, 0.26], [0.45, -0.55, 0.22]] as const) {
		for (const [col, k, oy] of [["#3a8a66", 1, 0.035], ["#72bd72", 0.9, 0]] as const) {
			const q = rng(Math.round(cx * 100 + 60))
			c.fillStyle = col
			for (let i = 0; i < 16; i++) circle(c, x + (cx + (q() - 0.5) * s * 1.4) * R, y + (cy + (q() - 0.5) * s + oy) * R, R * s * (0.18 + q() * 0.22) * k, col)
		}
	}
	c.strokeStyle = "#f4fbff"
	c.lineCap = "round"
	for (let i = 0; i < 18; i++) {
		const cx = x + (r() - 0.5) * R * 1.9, cy = y + (r() - 0.5) * R * 1.9, s = R * (0.1 + r() * 0.22)
		c.globalAlpha = 0.25 + r() * 0.4
		c.lineWidth = R * (0.03 + r() * 0.06)
		c.beginPath()
		c.moveTo(cx - s, cy + s * 0.25)
		c.quadraticCurveTo(cx, cy - s * 0.35, cx + s, cy)
		c.stroke()
	}
	c.globalAlpha = 1
	c.restore()
	sphereShade(c, x, y, R)
}

/** Minty little moon with craters. */
export const moonlet = (c: Ctx, W: number, H: number): void => {
	const r = rng(14), x = W / 2, y = H / 2, R = W * 0.36
	halo(c, x, y, R, "170,240,220")
	circle(c, x, y, R, "#79c3b4")
	for (let i = 0; i < 12; i++) {
		const a = r() * TAU, d = Math.sqrt(r()) * R * 0.72, s = R * (0.07 + r() * 0.13)
		circle(c, x + Math.cos(a) * d, y + Math.sin(a) * d, s, "#4f9b96")
		circle(c, x + Math.cos(a) * d + s * 0.16, y + Math.sin(a) * d + s * 0.2, s * 0.8, "#63aea6")
	}
	sphereShade(c, x, y, R)
}

const crater = (c: Ctx, x: number, y: number, s: number) => {
	const e = (dy: number, kx: number, ky: number, col: string) => {
		c.fillStyle = col
		c.beginPath()
		c.ellipse(x, y + dy, s * kx, s * ky, 0, 0, TAU)
		c.fill()
	}
	e(0, 1.18, 0.4, "rgba(214,200,244,.5)")
	e(s * 0.04, 1, 0.3, "rgba(52,40,100,.62)")
	e(s * 0.09, 0.86, 0.21, "rgba(112,96,160,.75)")
}

const dome = (c: Ctx, x: number, y: number, s: number) => {
	puff(c, x, y, s * 2.2, s * 0.8, "255,196,120", 0.35)
	c.strokeStyle = "#c9c2e8"
	c.lineWidth = s * 0.07
	c.beginPath()
	c.moveTo(x + s * 0.35, y - s * 0.8)
	c.lineTo(x + s * 0.55, y - s * 1.45)
	c.stroke()
	circle(c, x + s * 0.55, y - s * 1.48, s * 0.11, "#ff9f8f")
	const g = c.createRadialGradient(x - s * 0.4, y - s * 0.7, s * 0.1, x, y, s * 1.2)
	g.addColorStop(0, "#d9d4f5")
	g.addColorStop(1, "#655a9c")
	c.fillStyle = g
	c.beginPath()
	c.arc(x, y, s, Math.PI, TAU)
	c.fill()
	c.strokeStyle = "rgba(60,48,110,.5)"
	c.lineWidth = s * 0.05
	for (const k of [0.34, 0.72]) {
		c.beginPath()
		c.ellipse(x, y, s * k, s, 0, Math.PI, TAU)
		c.stroke()
	}
	c.fillStyle = "#4a3f80"
	c.fillRect(x - s * 1.12, y - s * 0.06, s * 2.24, s * 0.24)
	for (const k of [-0.55, 0, 0.55]) {
		puff(c, x + s * k, y - s * 0.34, s * 0.36, s * 0.36, "255,200,110", 0.55)
		circle(c, x + s * k, y - s * 0.34, s * 0.15, "#ffd98c")
		circle(c, x + s * k - s * 0.04, y - s * 0.38, s * 0.055, "#fff5d4")
	}
}

/** A toy-like rocket standing upright, base at (x, y). Also used for the flying one. */
const ship = (c: Ctx, x: number, y: number, s: number) => {
	const fin = (side: number) => {
		c.fillStyle = side < 0 ? "#f0806c" : "#c75a62"
		c.beginPath()
		c.moveTo(x + side * s * 0.26, y - s * 0.75)
		c.quadraticCurveTo(x + side * s * 0.72, y - s * 0.5, x + side * s * 0.62, y)
		c.quadraticCurveTo(x + side * s * 0.45, y - s * 0.24, x + side * s * 0.2, y - s * 0.2)
		c.fill()
	}
	fin(-1)
	fin(1)
	const body = () => {
		c.beginPath()
		c.moveTo(x, y - s * 1.9)
		c.bezierCurveTo(x + s * 0.5, y - s * 1.45, x + s * 0.45, y - s * 0.6, x + s * 0.24, y - s * 0.14)
		c.lineTo(x - s * 0.24, y - s * 0.14)
		c.bezierCurveTo(x - s * 0.45, y - s * 0.6, x - s * 0.5, y - s * 1.45, x, y - s * 1.9)
	}
	const g = c.createLinearGradient(x - s * 0.4, 0, x + s * 0.4, 0)
	g.addColorStop(0, "#fff8ee")
	g.addColorStop(0.55, "#ddd6ee")
	g.addColorStop(1, "#8d83bd")
	body()
	c.fillStyle = g
	c.fill()
	c.save()
	body()
	c.clip()
	c.fillStyle = "#e26d68"
	c.fillRect(x - s, y - s * 2, s * 2, s * 0.5)
	c.fillRect(x - s, y - s * 0.45, s * 2, s * 0.14)
	c.restore()
	circle(c, x, y - s * 1.05, s * 0.22, "#f2b95c")
	circle(c, x, y - s * 1.05, s * 0.155, "#4aa9c9")
	circle(c, x - s * 0.05, y - s * 1.1, s * 0.055, "#d8f6ff")
}

/**
 * The moon's surface below the horizon `hy`, in screen pixels. `table` is the outline of the deck,
 * so its glow and shadow fall on the ground.
 */
export const moonscape = (c: Ctx, W: number, H: number, hy: number, table: [number, number][]): void => {
	const r = rng(52), wide = W > H
	const ridge = (base: number, amp: number, seed: number, top: string, bottom: string, rim: string) => {
		const q = rng(seed), p1 = q() * 6, p2 = q() * 6
		const y = (x: number) => base - Math.sin(x / W * 6.5 + p1) * amp - Math.sin(x / W * 17 + p2) * amp * 0.35
		c.beginPath()
		c.moveTo(-W, H * 2)
		for (let x = -W; x <= W * 2; x += W / 90) c.lineTo(x, y(x))
		c.lineTo(W * 2, H * 2)
		const g = c.createLinearGradient(0, base - amp, 0, base + H * 0.45)
		g.addColorStop(0, top)
		g.addColorStop(1, bottom)
		c.fillStyle = g
		c.fill()
		c.strokeStyle = rim
		c.lineWidth = 2
		c.beginPath()
		for (let x = -W; x <= W * 2; x += W / 90) c.lineTo(x, y(x) + 1)
		c.stroke()
	}
	// Far mountains, then two nearer rolls of dusty ground.
	ridge(hy, Math.min(26, H * 0.028), 3, "#8a68a8", "#4b3d80", "rgba(255,206,190,.6)")
	ridge(hy + H * 0.028, Math.min(16, H * 0.018), 9, "#7a68ae", "#3a3272", "rgba(236,214,255,.55)")
	// Domes on the middle ground, clear of the middle.
	const s = wide ? Math.min(34, H * 0.042) : 19
	dome(c, W * (wide ? 0.105 : 0.29), hy + H * 0.052, s)
	dome(c, W * (wide ? 0.105 : 0.29) + s * 2, hy + H * 0.06, s * 0.6)
	dome(c, W * (wide ? 0.875 : 0.72), hy + H * 0.048, s * 0.8)
	ridge(hy + H * 0.085, Math.min(14, H * 0.016), 21, "#6b5ca2", "#2b255c", "rgba(214,204,255,.45)")
	// A parked rocket with its pad lights.
	const rx = W * (wide ? 0.895 : 0.9), ry = hy + H * (wide ? 0.25 : 0.085), rs = wide ? Math.min(58, H * 0.07) : 24
	puff(c, rx, ry, rs * 1.6, rs * 0.42, "90,230,215", 0.5)
	c.fillStyle = "#3f3874"
	c.beginPath()
	c.ellipse(rx, ry, rs * 1.05, rs * 0.26, 0, 0, TAU)
	c.fill()
	ship(c, rx, ry, rs)
	for (let i = -2; i <= 2; i++) circle(c, rx + i * rs * 0.42, ry + rs * (0.22 - Math.abs(i) * 0.045), rs * 0.055, "#a8fff0")
	for (let i = 0; i < 150; i++) {
		const t = r(), y = hy + H * 0.04 + t * t * H * 0.9, x = -W * 0.3 + r() * W * 1.6
		const k = (wide ? Math.min(W, 1300) : W * 1.8) * (0.004 + t * 0.02) * (0.3 + r() * r() * 1.4)
		if (Math.abs(x - rx) < rs * 1.5 && Math.abs(y - ry) < rs) continue
		crater(c, x, y, k)
	}
	for (let i = 0; i < 500; i++) {
		c.globalAlpha = 0.12 + r() * 0.3
		circle(c, -W * 0.3 + r() * W * 1.6, hy + H * 0.035 + r() * r() * H, 0.6 + r() * 2, r() < 0.5 ? "#c9bcf0" : "#2c2560")
	}
	c.globalAlpha = 1
	// Deck glow and shadow.
	const outline = (dy: number) => {
		c.beginPath()
		table.forEach(([x, y], i) => i ? c.lineTo(x, y + dy) : c.moveTo(x, y + dy))
		c.closePath()
	}
	c.save()
	c.shadowColor = "rgba(100,240,225,.85)"
	c.shadowBlur = 34
	c.fillStyle = "#1c1846"
	outline(4)
	c.fill()
	c.shadowColor = "rgba(14,8,42,.8)"
	c.shadowBlur = 40
	c.shadowOffsetY = 28
	outline(10)
	c.fill()
	c.restore()
}

/** Observation-dome frame across the top. Canvas is the screen strip from x = -0.15W to 1.15W. */
export const domeFrame = (c: Ctx, W: number, H: number, top: number, drop: number): void => {
	const wide = W > H
	const strut = (pts: [number, number, number, number, number, number], w: number) => {
		const [x0, y0, cx, cy, x1, y1] = pts
		c.lineCap = "round"
		for (const [col, k, d] of [["rgba(20,12,50,.45)", 1.5, 5], ["#3d356f", 1, 0], ["#6a5fa4", 0.62, -w * 0.08], ["#a99fd8", 0.14, -w * 0.3]] as const) {
			c.strokeStyle = col
			c.lineWidth = w * k
			c.beginPath()
			c.moveTo(x0, y0 + d)
			c.quadraticCurveTo(cx, cy + d, x1, y1 + d)
			c.stroke()
		}
		for (let i = 1; i < 9; i++) {
			const t = i / 9, u = 1 - t
			const x = u * u * x0 + 2 * u * t * cx + t * t * x1, y = u * u * y0 + 2 * u * t * cy + t * t * y1
			if (i % 2) { circle(c, x, y, w * 0.13, "#2d2758"); circle(c, x - w * 0.03, y - w * 0.03, w * 0.06, "#d9d2ff") }
			else {
				puff(c, x, y, w * 0.9, w * 0.9, "120,245,230", 0.55)
				circle(c, x, y, w * 0.19, "#c8fff6")
			}
		}
	}
	const w = wide ? Math.min(30, H * 0.033) : 15
	for (const side of [0, 1]) {
		const X = (v: number) => side ? W * (1 - v) : W * v
		strut([X(-0.02), top + drop * (wide ? 2.6 : 1.9), X(wide ? 0.01 : 0.02), top - 4, X(wide ? 0.27 : 0.34), -12], w)
	}
}

/** Little astronaut without the waving arm, which is its own sprite. Canvas 200 x 240 units. */
export const astronaut = (c: Ctx, W: number): void => {
	c.scale(W / 200, W / 200)
	const limb = (x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, w: number) => {
		c.lineCap = "round"
		for (const [col, k, d] of [["#8b83b8", 1, 0], ["#f1edfb", 0.76, -3]] as const) {
			c.strokeStyle = col
			c.lineWidth = w * k
			c.beginPath()
			c.moveTo(x0, y0)
			c.quadraticCurveTo(cx, cy + d, x1, y1 + d)
			c.stroke()
		}
	}
	const box = (x: number, y: number, w: number, h: number, r: number, col: string) => {
		c.fillStyle = col
		c.beginPath()
		c.roundRect(x, y, w, h, r)
		c.fill()
	}
	box(52, 108, 96, 76, 22, "#8b83b8")
	limb(82, 170, 72, 190, 62, 212, 30)
	limb(116, 170, 130, 188, 130, 214, 30)
	box(42, 208, 36, 20, 10, "#e58a5f")
	box(114, 210, 36, 20, 10, "#e58a5f")
	limb(72, 132, 44, 142, 36, 170, 27)
	circle(c, 35, 174, 14, "#e58a5f")
	box(64, 114, 72, 70, 28, "#f4f1fd")
	box(100, 116, 34, 66, 16, "#d4cdea")
	box(82, 140, 36, 24, 7, "#7d73ab")
	for (const [x, col] of [[91, "#ff8d7a"], [100, "#ffd166"], [109, "#72e0c8"]] as const) circle(c, x, 152, 4, col)
	box(64, 170, 72, 9, 4, "#e58a5f")
	circle(c, 100, 72, 56, "#f6f3ff")
	circle(c, 108, 78, 48, "#d8d1ee")
	circle(c, 100, 74, 45, "#2e2c66")
	// A friendly face inside the visor.
	circle(c, 100, 82, 32, "#f3bd94")
	c.fillStyle = "#7a4630"
	c.beginPath()
	c.arc(100, 78, 33, Math.PI * 1.02, Math.PI * 1.98)
	c.quadraticCurveTo(118, 66, 100, 62)
	c.quadraticCurveTo(84, 72, 68, 76)
	c.fill()
	for (const x of [87, 113]) { circle(c, x, 80, 5.5, "#2b1b36"); circle(c, x + 2, 78, 2, "#fff") }
	for (const x of [78, 122]) puff(c, x, 92, 9, 6, "240,100,110", 0.7)
	c.strokeStyle = "#7a3040"
	c.lineWidth = 3.5
	c.lineCap = "round"
	c.beginPath()
	c.arc(100, 88, 11, 0.25, Math.PI - 0.25)
	c.stroke()
	c.strokeStyle = "rgba(190,240,255,.75)"
	c.lineWidth = 7
	c.beginPath()
	c.arc(100, 74, 38, Math.PI * 1.08, Math.PI * 1.38)
	c.stroke()
	circle(c, 133, 70, 4, "rgba(190,240,255,.7)")
}
/** Raised, waving arm. The shoulder is at (20, 84) of a 100 x 100 canvas. */
export const arm = (c: Ctx, W: number): void => {
	c.scale(W / 100, W / 100)
	c.lineCap = "round"
	for (const [col, w, d] of [["#8b83b8", 27, 0], ["#f1edfb", 20, -2]] as const) {
		c.strokeStyle = col
		c.lineWidth = w
		c.beginPath()
		c.moveTo(20, 84 + d)
		c.quadraticCurveTo(54, 78 + d, 62, 40 + d)
		c.stroke()
	}
	circle(c, 64, 32, 14, "#e58a5f")
	circle(c, 52, 33, 6, "#e58a5f")
}

/** A mint-green friend waving from a saucer. Canvas 200 x 170 units. */
export const alien = (c: Ctx, W: number): void => {
	c.scale(W / 200, W / 200)
	puff(c, 100, 140, 75, 30, "110,245,225", 0.75)
	c.strokeStyle = "#5fbf7c"
	c.lineWidth = 6
	c.lineCap = "round"
	for (const side of [-1, 1]) {
		c.beginPath()
		c.moveTo(100 + side * 16, 46)
		c.quadraticCurveTo(100 + side * 22, 28, 100 + side * 34, 22)
		c.stroke()
		circle(c, 100 + side * 35, 21, 8, "#ffd166")
	}
	c.strokeStyle = "#7fd692"
	c.lineWidth = 12
	c.beginPath()
	c.moveTo(126, 92)
	c.quadraticCurveTo(146, 90, 148, 68)
	c.stroke()
	circle(c, 148, 66, 9, "#8fe3a0")
	circle(c, 100, 74, 36, "#8fe3a0")
	circle(c, 100, 108, 25, "#6cc884")
	for (const x of [85, 115]) { circle(c, x, 70, 11, "#fff"); circle(c, x + 1, 72, 7, "#2a2050"); circle(c, x + 4, 69, 2.6, "#fff") }
	c.strokeStyle = "#2e6b48"
	c.lineWidth = 3.5
	c.beginPath()
	c.arc(100, 82, 12, 0.3, Math.PI - 0.3)
	c.stroke()
	const glass = c.createLinearGradient(50, 20, 150, 110)
	glass.addColorStop(0, "rgba(200,245,255,.3)")
	glass.addColorStop(1, "rgba(150,180,255,.06)")
	c.fillStyle = glass
	c.strokeStyle = "rgba(210,245,255,.6)"
	c.lineWidth = 3
	c.beginPath()
	c.ellipse(100, 108, 58, 66, 0, Math.PI, TAU)
	c.fill()
	c.stroke()
	const g = c.createLinearGradient(0, 98, 0, 146)
	g.addColorStop(0, "#d8d0fa")
	g.addColorStop(0.5, "#8d80c8")
	g.addColorStop(1, "#4b4088")
	c.fillStyle = g
	c.beginPath()
	c.ellipse(100, 118, 92, 27, 0, 0, TAU)
	c.fill()
	c.fillStyle = "rgba(255,255,255,.35)"
	c.beginPath()
	c.ellipse(100, 108, 62, 8, 0, 0, TAU)
	c.fill()
	for (let i = -2; i <= 2; i++) {
		circle(c, 100 + i * 34, 124 + (2 - Math.abs(i)) * 5, 7, i % 2 ? "#ff9fb2" : "#ffe08a")
	}
}

/** Flying rocket with its flame, nose to the right. Canvas 200 x 100 units. */
export const rocket = (c: Ctx, W: number): void => {
	c.scale(W / 200, W / 200)
	puff(c, 52, 50, 52, 26, "255,170,90", 0.8)
	for (const [col, len, w] of [["#ff8a5c", 62, 17], ["#ffd166", 42, 11], ["#fff6d0", 22, 6]] as const) {
		c.fillStyle = col
		c.beginPath()
		c.moveTo(80, 50 - w)
		c.quadraticCurveTo(80 - len * 0.5, 50 - w * 0.8, 80 - len, 50)
		c.quadraticCurveTo(80 - len * 0.5, 50 + w * 0.8, 80, 50 + w)
		c.fill()
	}
	c.translate(74, 50)
	c.rotate(Math.PI / 2)
	ship(c, 0, 0, 56)
}

/** Deck plating: soft hexagon plates, tiles in both directions (canvas is sqrt(3) : 1). */
export const plates = (c: Ctx, W: number, H: number): void => {
	const r = rng(64)
	c.fillStyle = "#1d1c45"
	c.fillRect(0, 0, W, H)
	const R = H / 3, dx = Math.sqrt(3) * R, cols = Math.round(W / dx)
	const tones = ["#3a3a70", "#40407a", "#37406f", "#444080", "#3d3873"]
	const seeds = Array.from({ length: cols * 2 }, () => Math.floor(r() * 1e6))
	const hex = (x: number, y: number, s: number) => {
		c.beginPath()
		for (let i = 0; i < 6; i++) {
			const a = Math.PI / 6 + (i * Math.PI) / 3
			c.lineTo(x + Math.cos(a) * s * (W / cols) / dx, y + Math.sin(a) * s)
		}
		c.closePath()
	}
	for (let row = -1; row <= 2; row++) for (let i = -1; i <= cols; i++) {
		const odd = ((row % 2) + 2) % 2
		const q = rng(seeds[((i + cols) % cols) + odd * cols]!)
		const x = (i + odd * 0.5) * (W / cols), y = row * R * 1.5
		hex(x, y + 1.5, R * 0.95)
		c.fillStyle = "#5d5a9c"
		c.fill()
		hex(x, y + 3.5, R * 0.93)
		c.fillStyle = tones[Math.floor(q() * tones.length)]!
		c.fill()
		c.save()
		c.clip()
		puff(c, x - R * 0.3, y - R * 0.35, R, R * 0.8, "170,165,240", 0.16)
		for (let k = 0; k < 50; k++) {
			c.globalAlpha = 0.05 + q() * 0.1
			circle(c, x + (q() - 0.5) * R * 1.7, y + (q() - 0.5) * R * 1.8, 1 + q() * 2.5, q() < 0.5 ? "#c8c4ff" : "#14123a")
		}
		c.globalAlpha = 1
		c.restore()
		for (let k = 0; k < 6; k += 1) {
			const a = Math.PI / 6 + (k * Math.PI) / 3
			const bx = x + Math.cos(a) * R * 0.74, by = y + Math.sin(a) * R * 0.74
			if (k % 3) continue
			circle(c, bx, by + 1.5, R * 0.04, "#1f1c48")
			circle(c, bx, by, R * 0.028, "#8f8ac8")
		}
	}
}

/** The landing pad under the deck and pile: calm and matte, so cards stay the brightest thing. */
export const pad = (c: Ctx, W: number, H: number): void => {
	const r = rng(77), rx = W * 0.46, ry = H * 0.45
	c.translate(W / 2, H / 2)
	const ell = (k: number) => { c.beginPath(); c.ellipse(0, 0, rx * k, ry * k, 0, 0, TAU) }
	c.save()
	c.shadowColor = "rgba(8,4,30,.8)"
	c.shadowBlur = W * 0.028
	c.shadowOffsetY = W * 0.012
	ell(1)
	c.fillStyle = "#8c85b4"
	c.fill()
	c.restore()
	const ring = (k: number, fill: string) => { ell(k); c.fillStyle = fill; c.fill() }
	ring(0.975, "#565087")
	ring(0.9, "#2f7d86")
	ring(0.84, "#4b4a80")
	const g = c.createRadialGradient(-rx * 0.25, -ry * 0.3, 0, 0, 0, rx)
	g.addColorStop(0, "#68649a")
	g.addColorStop(1, "#454272")
	ell(0.8)
	c.fillStyle = g
	c.fill()
	// Moon dust speckle and faint engraved stars and orbits.
	c.save()
	c.clip()
	for (let i = 0; i < 1100; i++) {
		c.globalAlpha = 0.06 + r() * 0.12
		circle(c, (r() - 0.5) * rx * 2, (r() - 0.5) * ry * 2, 0.8 + r() * 2.4, r() < 0.5 ? "#d6d0ff" : "#1c1844")
	}
	c.globalAlpha = 0.2
	c.strokeStyle = "#cfc8ff"
	c.lineWidth = W * 0.0035
	ell(0.56)
	c.stroke()
	c.setLineDash([W * 0.012, W * 0.016])
	ell(0.68)
	c.stroke()
	c.setLineDash([])
	c.restore()
	c.globalAlpha = 0.35
	for (let i = 0; i < 8; i++) {
		const a = (i / 8) * TAU + 0.35
		sparkle(c, Math.cos(a) * rx * 0.68, Math.sin(a) * ry * 0.68, W * 0.016, "#e4deff")
	}
	c.globalAlpha = 1
	for (let i = 0; i < 24; i++) {
		const a = (i / 24) * TAU, x = Math.cos(a) * rx * 0.938, y = Math.sin(a) * ry * 0.938
		puff(c, x, y, W * 0.022, W * 0.022, "140,255,235", 0.55)
		circle(c, x, y, W * 0.0055, "#d5fff6")
	}
}

export const softDot = (c: Ctx, W: number, H: number): void => {
	const g = c.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W / 2)
	g.addColorStop(0, "rgba(255,255,255,1)")
	g.addColorStop(0.25, "rgba(255,255,255,.5)")
	g.addColorStop(0.6, "rgba(255,255,255,.12)")
	g.addColorStop(1, "rgba(255,255,255,0)")
	c.fillStyle = g
	c.fillRect(0, 0, W, H)
}
/** Four-pointed twinkle. */
export const starDot = (c: Ctx, W: number, H: number): void => {
	puff(c, W / 2, H / 2, W * 0.3, H * 0.3, "255,255,255", 0.6)
	sparkle(c, W / 2, H / 2, W * 0.48, "rgba(255,255,255,.95)")
}
