import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from "three"

/** Storybook reef painted with 2D canvas brushes. Seeded, so the reef is the same every time. */
type Ctx = CanvasRenderingContext2D
export const rng = (seed: number) => () => {
	seed = (seed + 0x6d2b79f5) | 0
	let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
export const mix = (a: string, b: string, t: number): string => {
	const x = rgb(a), y = rgb(b)
	return `#${x.map((v, i) => Math.round(v + (y[i]! - v) * t).toString(16).padStart(2, "0")).join("")}`
}

export const paint = (w: number, h: number, draw: (c: Ctx, w: number, h: number) => void, repeat = false): CanvasTexture => {
	const el = document.createElement("canvas")
	el.width = w
	el.height = h
	draw(el.getContext("2d")!, w, h)
	const t = new CanvasTexture(el)
	t.colorSpace = SRGBColorSpace
	t.anisotropy = 4
	if (repeat) t.wrapS = t.wrapT = RepeatWrapping
	return t
}

const oval = (c: Ctx, x: number, y: number, rx: number, ry: number, fill: string | CanvasGradient, a = 0) => {
	c.fillStyle = fill
	c.beginPath()
	c.ellipse(x, y, rx, ry, a, 0, 7)
	c.fill()
}
const glow = (c: Ctx, x: number, y: number, rx: number, ry: number, inner: string, outer: string) => {
	c.save()
	c.translate(x, y)
	c.scale(rx, ry)
	const g = c.createRadialGradient(0, 0, 0, 0, 0, 1)
	g.addColorStop(0, inner)
	g.addColorStop(1, outer)
	c.fillStyle = g
	c.fillRect(-1, -1, 2, 2)
	c.restore()
}

// --- painted corals, used by both distant layers ---------------------------
/** A forked coral with round finger tips, growing up from (x, y). */
const branchCoral = (c: Ctx, r: () => number, x: number, y: number, s: number, col: string, lit: string) => {
	const grow = (x0: number, y0: number, a: number, len: number, w: number, depth: number) => {
		const x1 = x0 + Math.cos(a) * len, y1 = y0 + Math.sin(a) * len
		c.lineCap = "round"
		for (const [k, dx, tone] of [[1, 0, col], [0.4, -w * 0.18, lit]] as const) {
			c.strokeStyle = tone
			c.lineWidth = w * k
			c.beginPath()
			c.moveTo(x0 + dx, y0)
			c.quadraticCurveTo((x0 + x1) / 2 + (a + 1.57) * w * 0.6 + dx, (y0 + y1) / 2, x1 + dx, y1)
			c.stroke()
		}
		if (depth > 0) for (const d of [-1, 1]) grow(x1, y1, a + d * (0.32 + r() * 0.35), len * (0.7 + r() * 0.2), w * 0.74, depth - 1)
	}
	for (const d of [-0.55, 0, 0.55]) grow(x + d * s * 0.3, y, -1.57 + d * 0.8 + (r() - 0.5) * 0.3, s * 0.34, s * 0.14, 2)
}

/** A rounded brain coral with meandering grooves. */
const dome = (c: Ctx, r: () => number, x: number, y: number, s: number, col: string, lit: string, dark: string) => {
	const g = c.createRadialGradient(x - s * 0.35, y - s * 0.6, s * 0.05, x, y - s * 0.2, s * 1.1)
	g.addColorStop(0, lit)
	g.addColorStop(0.55, col)
	g.addColorStop(1, dark)
	c.save()
	c.beginPath()
	c.ellipse(x, y, s, s * 0.8, 0, Math.PI, 0)
	c.lineTo(x + s, y + s)
	c.lineTo(x - s, y + s)
	c.clip()
	c.fillStyle = g
	c.fillRect(x - s, y - s, s * 2, s * 2)
	c.strokeStyle = dark
	c.globalAlpha = 0.45
	c.lineWidth = s * 0.05
	for (let k = 0; k < 9; k++) {
		c.beginPath()
		const yy = y - s * 0.75 + k * s * 0.17, f = r() * 6
		for (let i = 0; i <= 24; i++) {
			const px = x - s + (i / 12) * s, py = yy + Math.sin(i * 1.3 + f) * s * 0.055 + ((px - x) / s) ** 2 * s * 0.25
			if (i) c.lineTo(px, py); else c.moveTo(px, py)
		}
		c.stroke()
	}
	c.restore()
	c.globalAlpha = 1
}

const tubes = (c: Ctx, r: () => number, x: number, y: number, s: number, col: string, lit: string, dark: string) => {
	for (let i = 0; i < 6; i++) {
		const tx = x + (i - 2.5) * s * 0.26 + (r() - 0.5) * s * 0.1, h = s * (0.5 + r() * 0.8), w = s * (0.2 + r() * 0.08), lean = (i - 2.5) * s * 0.06
		const g = c.createLinearGradient(tx - w / 2, 0, tx + w / 2, 0)
		g.addColorStop(0, col)
		g.addColorStop(0.3, lit)
		g.addColorStop(1, dark)
		c.fillStyle = g
		c.beginPath()
		c.moveTo(tx - w * 0.4, y)
		c.quadraticCurveTo(tx - w * 0.3, y - h * 0.6, tx + lean - w * 0.55, y - h)
		c.lineTo(tx + lean + w * 0.55, y - h)
		c.quadraticCurveTo(tx + w * 0.55, y - h * 0.5, tx + w * 0.45, y)
		c.fill()
		oval(c, tx + lean, y - h, w * 0.56, w * 0.24, lit)
		oval(c, tx + lean, y - h, w * 0.36, w * 0.13, dark)
	}
}

/** Lacy sea fan. Also used on its own transparent texture. */
export const fan = (c: Ctx, r: () => number, x: number, y: number, s: number, col: string, lit: string) => {
	const grow = (x0: number, y0: number, a: number, len: number, w: number, depth: number) => {
		const x1 = x0 + Math.cos(a) * len, y1 = y0 + Math.sin(a) * len
		c.lineCap = "round"
		c.strokeStyle = depth < 2 ? lit : col
		c.lineWidth = w
		c.beginPath()
		c.moveTo(x0, y0)
		c.quadraticCurveTo((x0 + x1) / 2 + (r() - 0.5) * len * 0.3, (y0 + y1) / 2, x1, y1)
		c.stroke()
		if (depth > 0) for (const d of [-1, 0.05, 1]) grow(x1, y1, a + d * (0.34 + r() * 0.18), len * (0.72 + r() * 0.12), w * 0.66, depth - 1)
		else oval(c, x1, y1, w * 1.5, w * 1.5, lit)
	}
	for (const d of [-0.5, 0, 0.5]) grow(x, y, -1.57 + d * 1.2, s * 0.32, s * 0.055, 4)
}

/** Sunlit surface, soft distant reefs and a pale sandy bed. `sx` is where the sun is; the horizon is 26% down. */
export const farSea = (c: Ctx, W: number, H: number, sx: number): void => {
	const r = rng(7), hy = H * 0.26
	const sea = c.createLinearGradient(0, 0, 0, H)
	sea.addColorStop(0, "#a8ecdf")
	sea.addColorStop(hy / H, "#6fd0d2")
	sea.addColorStop(0.45, "#43adbf")
	sea.addColorStop(1, "#1c6a8c")
	c.fillStyle = sea
	c.fillRect(0, 0, W, H)
	// Ripples on the underside of the surface.
	for (let i = 0; i < 260; i++) {
		const t = r() ** 1.6, y = t * hy * 0.75, w = W * (0.008 + r() * 0.03) * (1 - t * 0.6)
		c.globalAlpha = (0.12 + r() * 0.34) * (1 - t)
		oval(c, r() * W, y, w, w * 0.14, "#f4fff4", (r() - 0.5) * 0.2)
	}
	c.globalAlpha = 1
	// Distant schools.
	for (let i = 0; i < 46; i++) {
		const x = W * (i < 24 ? 0.6 : 0.22) + (r() - 0.5) * W * 0.13, y = hy * (i < 24 ? 0.55 : 0.85) + (r() - 0.5) * H * 0.04, s = W * (0.0035 + r() * 0.0025)
		c.globalAlpha = 0.32
		oval(c, x, y, s, s * 0.5, "#2a7f95")
		c.beginPath()
		c.moveTo(x - s * 0.7, y)
		c.lineTo(x - s * 1.7, y - s * 0.55)
		c.lineTo(x - s * 1.7, y + s * 0.55)
		c.fill()
	}
	c.globalAlpha = 1
	for (let k = 0; k < 4; k++) {
		const haze = 0.66 - k * 0.19, base = hy + H * (0.035 + k * 0.085)
		const tone = (hex: string) => mix(hex, "#62c0c8", haze)
		c.fillStyle = tone("#3d6f86")
		c.beginPath()
		c.moveTo(0, H)
		for (let x = 0; x <= W; x += W / 90) c.lineTo(x, base - Math.abs(Math.sin((x / W) * (7 + k * 2) + k * 2.4)) * H * 0.045 - Math.sin((x / W) * 23 + k) * H * 0.008)
		c.lineTo(W, H)
		c.fill()
		const s = H * (0.022 + k * 0.012)
		for (let x = 0; x < W; x += s * (1.6 + r() * 1.6)) {
			const y = base - Math.abs(Math.sin((x / W) * (7 + k * 2) + k * 2.4)) * H * 0.035 + r() * s * 0.6, kind = r()
			const [col, lit, dark] = ([["#c9586e", "#f2a08c", "#7a3560"], ["#d9883f", "#f7c56a", "#90502f"], ["#8a5fb0", "#c495d4", "#4d3a7c"], ["#2f9a8a", "#74cdb0", "#1f5a68"]] as const)[Math.floor(r() * 4)]!
			if (kind < 0.3) branchCoral(c, r, x, y, s * 1.5, tone(col), tone(lit))
			else if (kind < 0.55) tubes(c, r, x, y, s, tone(col), tone(lit), tone(dark))
			else if (kind < 0.75) fan(c, r, x, y, s * 1.7, tone(col), tone(lit))
			else dome(c, r, x, y, s * (0.7 + r() * 0.6), tone(col), tone(lit), tone(dark))
		}
		// Water thickens between the ridges.
		const g = c.createLinearGradient(0, base - H * 0.03, 0, base + H * 0.09)
		g.addColorStop(0, "rgba(96,192,200,0)")
		g.addColorStop(1, `rgba(86,184,196,${0.45 - k * 0.09})`)
		c.fillStyle = g
		c.fillRect(0, base - H * 0.03, W, H * 0.12)
	}
	glow(c, sx * W, -H * 0.02, W * 0.32, H * 0.34, "rgba(255,255,226,.95)", "rgba(230,255,220,0)")
}

/** Nearer coral garden on a transparent ground, for parallax. */
export const nearReef = (c: Ctx, W: number, H: number): void => {
	const r = rng(31)
	const pal = [["#d4536a", "#ff9f8a", "#7f2f5c"], ["#e08a35", "#ffcb62", "#99492a"], ["#8f5cb8", "#cd97dc", "#4c347c"], ["#22968c", "#6fd3b0", "#175566"], ["#d96f96", "#ffb3c2", "#8a3f74"]] as const
	for (let row = 0; row < 2; row++) {
		const haze = 0.3 - row * 0.22, tone = (hex: string) => mix(hex, "#4aa9bb", haze)
		const base = H * (0.55 + row * 0.2)
		// Dip in the middle keeps the area behind the cards open and calm.
		const dip = (x: number) => (1 - Math.min(1, Math.abs(x / W - 0.5) * 2.3)) * H * 0.2
		const s = H * (0.11 + row * 0.035)
		for (let x = -s * 0.3, i = 0; x < W + s; x += s * (0.95 + r() * 0.5), i++) {
			const y = base + dip(x) + (r() - 0.5) * H * 0.07, [col, lit, dark] = pal[Math.floor(r() * pal.length)]!
			const kind = (i + Math.floor(r() * 2) + row) % 4
			if (kind === 0) branchCoral(c, r, x, y, s * 1.7, tone(col), tone(lit))
			else if (kind === 1) tubes(c, r, x, y, s * 0.95, tone(col), tone(lit), tone(dark))
			else if (kind === 2) fan(c, r, x, y, s * 1.9, tone(col), tone(lit))
			else dome(c, r, x, y, s * (0.55 + r() * 0.3), tone(col), tone(lit), tone(dark))
			// Rocks the corals sit on.
			for (let k = 0; k < 4; k++) dome(c, r, x + (r() - 0.5) * s * 1.6, y + s * (0.25 + r() * 0.3), s * (0.4 + r() * 0.3), tone("#3f6077"), tone("#73919c"), tone("#24405c"))
		}
		c.fillStyle = tone("#2c4d68")
		c.beginPath()
		c.moveTo(0, H)
		for (let x = 0; x <= W; x += W / 40) c.lineTo(x, base + dip(x) + s * 0.55 + Math.sin(x * 0.03 + row) * s * 0.1)
		c.lineTo(W, H)
		c.fill()
	}
}

/** Rippled sand with tiny shell flecks. Tiles. */
export const sand = (c: Ctx, W: number, H: number): void => {
	const r = rng(13)
	c.fillStyle = "#bd9c76"
	c.fillRect(0, 0, W, H)
	const wrap = (draw: (ox: number, oy: number) => void) => { for (const ox of [-W, 0, W]) for (const oy of [-H, 0, H]) draw(ox, oy) }
	for (let i = 0; i < 60; i++) {
		const x = r() * W, y = r() * H, s = W * (0.04 + r() * 0.1), col = r() < 0.5 ? "rgba(236,208,164," : "rgba(128,98,92,"
		wrap((ox, oy) => glow(c, x + ox, y + oy, s, s * 0.7, `${col}.28)`, `${col}0)`))
	}
	const lines = 15
	for (let k = 0; k < lines; k++) {
		for (const [dy, col, w] of [[0, "rgba(255,232,190,.20)", 0.012], [H * 0.016, "rgba(106,74,70,.17)", 0.014]] as const) {
			c.strokeStyle = col
			c.lineWidth = H * w
			for (const oy of [-H, 0, H]) {
				c.beginPath()
				for (let i = 0; i <= 64; i++) {
					const u = i / 64, y = (k / lines) * H + Math.sin(u * 6.2832 * 2 + k * 1.3) * H * 0.014 + Math.sin(u * 6.2832 * 5 + k * 3.7) * H * 0.006 + dy + oy
					if (i) c.lineTo(u * W, y); else c.moveTo(0, y)
				}
				c.stroke()
			}
		}
	}
	for (let i = 0; i < 2600; i++) {
		c.globalAlpha = 0.15 + r() * 0.3
		oval(c, r() * W, r() * H, 0.8 + r() * 2.2, 0.8 + r() * 1.8, ["#fff0d4", "#7b5a55", "#e2a08c", "#f4d9ac"][Math.floor(r() * 4)]!)
	}
	c.globalAlpha = 1
}

/** A wide scalloped shell in soft pearl colours: calm, so the pile on top stays the brightest thing. */
export const shell = (c: Ctx, W: number, H: number): void => {
	c.translate(W / 2, H / 2)
	const rx = W * 0.455, ry = H * 0.44, lobes = 24
	const outline = (k: number) => {
		c.beginPath()
		for (let i = 0; i <= 480; i++) {
			const a = (i / 480) * Math.PI * 2, b = 1 + 0.045 * Math.abs(Math.sin((a * lobes) / 2))
			const x = Math.cos(a) * rx * b * k, y = Math.sin(a) * ry * b * k
			if (i) c.lineTo(x, y); else c.moveTo(x, y)
		}
		c.closePath()
	}
	c.save()
	c.shadowColor = "rgba(40,24,44,.6)"
	c.shadowBlur = W * 0.024
	c.shadowOffsetY = W * 0.014
	// Hinge wings at the far side.
	c.fillStyle = "#b7898f"
	c.beginPath()
	c.moveTo(-rx * 0.34, -ry * 0.82)
	c.quadraticCurveTo(-rx * 0.3, -ry * 1.12, -rx * 0.16, -ry * 1.1)
	c.lineTo(rx * 0.16, -ry * 1.1)
	c.quadraticCurveTo(rx * 0.3, -ry * 1.12, rx * 0.34, -ry * 0.82)
	c.fill()
	outline(1)
	const g = c.createRadialGradient(0, -ry * 0.7, rx * 0.05, 0, 0, rx)
	g.addColorStop(0, "#e2c3b4")
	g.addColorStop(0.6, "#c9a0a2")
	g.addColorStop(1, "#a97d98")
	c.fillStyle = g
	c.fill()
	c.restore()
	// Ridges fanning out from the hinge.
	c.save()
	outline(1)
	c.clip()
	const hx = 0, hy = -ry * 1.04
	for (let i = 0; i <= 22; i++) {
		const a = 0.04 + (i / 22) * (Math.PI - 0.08), ex = Math.cos(a) * rx * 2.4, ey = hy + Math.sin(a) * ry * 3.4
		for (const [off, col, w] of [[0, "rgba(255,236,222,.34)", 0.02], [W * 0.015, "rgba(110,62,96,.20)", 0.012]] as const) {
			c.strokeStyle = col
			c.lineWidth = W * w
			c.beginPath()
			c.moveTo(hx, hy)
			c.quadraticCurveTo((hx + ex) / 2 + off + Math.cos(a) * W * 0.04, (hy + ey) / 2, ex + off * 2, ey)
			c.stroke()
		}
	}
	for (let k = 1; k < 7; k++) {
		c.strokeStyle = k % 2 ? "rgba(255,244,232,.20)" : "rgba(112,70,100,.13)"
		c.lineWidth = H * 0.007
		c.beginPath()
		c.ellipse(hx, hy, rx * 0.31 * k, ry * 0.31 * k, 0, 0, Math.PI)
		c.stroke()
	}
	// Pearly sheen.
	glow(c, -rx * 0.45, -ry * 0.3, rx * 0.6, ry * 0.5, "rgba(186,240,232,.34)", "rgba(186,240,232,0)")
	glow(c, rx * 0.5, ry * 0.35, rx * 0.6, ry * 0.5, "rgba(206,178,250,.30)", "rgba(206,178,250,0)")
	c.restore()
	c.strokeStyle = "rgba(255,232,214,.6)"
	c.lineWidth = W * 0.007
	outline(0.985)
	c.stroke()
}

/** Net of light, white on black. Tiles. */
export const caustic = (c: Ctx, W: number, H: number): void => {
	const r = rng(99), n = 6, pts: [number, number][] = []
	for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) pts.push([(i + 0.15 + r() * 0.7) / n, (j + 0.15 + r() * 0.7) / n])
	const img = c.createImageData(W, H)
	for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
		const u = x / W + Math.sin((y / H) * 12.566) * 0.02, v = y / H + Math.sin((x / W) * 18.85) * 0.018
		let a = 9, b = 9
		for (const [px, py] of pts) {
			let dx = Math.abs(u - px) % 1, dy = Math.abs(v - py) % 1
			dx = Math.min(dx, 1 - dx)
			dy = Math.min(dy, 1 - dy)
			const d = dx * dx + dy * dy
			if (d < a) { b = a; a = d } else if (d < b) b = d
		}
		const e = Math.max(0, 1 - (Math.sqrt(b) - Math.sqrt(a)) * n * 2.6), k = (y * W + x) * 4
		img.data[k] = img.data[k + 1] = img.data[k + 2] = Math.round(e * e * e * 255)
		img.data[k + 3] = 255
	}
	c.putImageData(img, 0, 0)
}

export const softDot = (c: Ctx, W: number, H: number): void => glow(c, W / 2, H / 2, W / 2, H / 2, "rgba(255,255,255,1)", "rgba(255,255,255,0)")

export const bubble = (c: Ctx, W: number, H: number): void => {
	const x = W / 2, y = H / 2, R = W * 0.44
	const g = c.createRadialGradient(x, y, R * 0.4, x, y, R)
	g.addColorStop(0, "rgba(220,255,255,.04)")
	g.addColorStop(0.82, "rgba(220,255,255,.28)")
	g.addColorStop(1, "rgba(255,255,255,.85)")
	oval(c, x, y, R, R, g)
	oval(c, x - R * 0.36, y - R * 0.4, R * 0.24, R * 0.16, "rgba(255,255,255,.95)", -0.7)
	oval(c, x + R * 0.4, y + R * 0.42, R * 0.1, R * 0.07, "rgba(255,255,255,.6)", -0.7)
}

export const beams = (c: Ctx, W: number, H: number): void => {
	const r = rng(5)
	c.filter = `blur(${W * 0.014}px)`
	for (let i = 0; i < 8; i++) {
		const x = W * (0.04 + i * 0.11 + r() * 0.04), w = W * (0.015 + r() * 0.05)
		const g = c.createLinearGradient(0, 0, 0, H)
		g.addColorStop(0, `rgba(255,255,255,${0.35 + r() * 0.4})`)
		g.addColorStop(0.92, "rgba(255,255,255,0)")
		c.fillStyle = g
		c.beginPath()
		c.moveTo(x, 0)
		c.lineTo(x + w, 0)
		c.lineTo(x + w * 2.4 + W * 0.13, H)
		c.lineTo(x + W * 0.13 - w * 0.5, H)
		c.fill()
	}
	c.filter = "none"
}

/** A lone sea fan filling its texture, root at the bottom centre. */
export const seaFan = (c: Ctx, W: number, H: number): void => {
	fan(c, rng(17), W / 2, H * 0.98, H * 0.95, "#ffffff", "#ffffff")
}

/** Three storybook fish, facing right, one per third of the height. */
export const fishSheet = (c: Ctx, W: number, H: number): void => {
	const h = H / 3
	const kinds = [["#ff8a3d", "#ffffff", "#c9531f"], ["#ffd23f", "#3a7fd5", "#d29312"], ["#e77fc0", "#8fe3f0", "#9a4f9c"]] as const
	kinds.forEach(([body, stripe, edge], i) => {
		c.save()
		c.translate(0, h * i)
		c.fillStyle = edge
		c.beginPath()
		c.moveTo(W * 0.3, h * 0.5)
		c.quadraticCurveTo(W * 0.1, h * 0.08, W * 0.04, h * 0.16)
		c.quadraticCurveTo(W * 0.14, h * 0.5, W * 0.04, h * 0.84)
		c.quadraticCurveTo(W * 0.1, h * 0.92, W * 0.3, h * 0.5)
		c.fill()
		c.beginPath()
		c.moveTo(W * 0.38, h * 0.3)
		c.quadraticCurveTo(W * 0.5, -h * 0.04, W * 0.68, h * 0.24)
		c.fill()
		c.beginPath()
		c.ellipse(W * 0.58, h * 0.5, W * 0.36, h * 0.34, 0, 0, 7)
		c.fillStyle = body
		c.fill()
		c.save()
		c.clip()
		c.fillStyle = stripe
		for (const x of [0.4, 0.62]) {
			c.beginPath()
			c.ellipse(W * x, h * 0.5, W * 0.04, h * 0.5, 0.12, 0, 7)
			c.fill()
		}
		glow(c, W * 0.6, h * 0.24, W * 0.36, h * 0.24, "rgba(255,255,255,.6)", "rgba(255,255,255,0)")
		glow(c, W * 0.58, h * 0.95, W * 0.4, h * 0.34, "rgba(80,20,80,.42)", "rgba(80,20,80,0)")
		c.restore()
		oval(c, W * 0.55, h * 0.64, W * 0.09, h * 0.09, edge, 0.5)
		oval(c, W * 0.8, h * 0.42, h * 0.13, h * 0.13, "#ffffff")
		oval(c, W * 0.815, h * 0.43, h * 0.08, h * 0.08, "#1c2340")
		oval(c, W * 0.83, h * 0.4, h * 0.028, h * 0.028, "#ffffff")
		c.strokeStyle = edge
		c.lineWidth = h * 0.03
		c.beginPath()
		c.arc(W * 0.86, h * 0.56, h * 0.08, 0.3, 2.2)
		c.stroke()
		c.restore()
	})
}

/** Sea turtle: the left half is head and shell (facing right), the right half one flipper (root at its left). */
export const turtleSheet = (c: Ctx, W: number, H: number): void => {
	const S = H
	const skin = "#6fb98a", skinDark = "#3f8068"
	const spots = (x: number, y: number, rx: number, ry: number, n: number, seed: number) => {
		const r = rng(seed)
		for (let i = 0; i < n; i++) {
			const a = r() * 6.28, d = Math.sqrt(r()) * 0.85
			oval(c, x + Math.cos(a) * rx * d, y + Math.sin(a) * ry * d, S * (0.01 + r() * 0.018), S * (0.008 + r() * 0.014), skinDark, r() * 3)
		}
	}
	// Head and neck.
	oval(c, S * 0.74, S * 0.56, S * 0.13, S * 0.09, skin, -0.25)
	oval(c, S * 0.84, S * 0.48, S * 0.14, S * 0.125, skin, -0.2)
	spots(S * 0.82, S * 0.44, S * 0.08, S * 0.06, 9, 2)
	oval(c, S * 0.885, S * 0.455, S * 0.038, S * 0.04, "#ffffff")
	oval(c, S * 0.895, S * 0.46, S * 0.025, S * 0.027, "#1c2a38")
	oval(c, S * 0.903, S * 0.45, S * 0.009, S * 0.009, "#ffffff")
	c.strokeStyle = skinDark
	c.lineWidth = S * 0.012
	c.beginPath()
	c.arc(S * 0.905, S * 0.5, S * 0.05, 0.5, 2.1)
	c.stroke()
	oval(c, S * 0.43, S * 0.62, S * 0.31, S * 0.12, "#e8d79a")
	// Shell.
	const g = c.createRadialGradient(S * 0.34, S * 0.3, S * 0.02, S * 0.43, S * 0.5, S * 0.42)
	g.addColorStop(0, "#c9d877")
	g.addColorStop(0.5, "#6f9a55")
	g.addColorStop(1, "#38603f")
	c.fillStyle = g
	c.beginPath()
	c.moveTo(S * 0.08, S * 0.6)
	c.bezierCurveTo(S * 0.14, S * 0.14, S * 0.66, S * 0.12, S * 0.77, S * 0.58)
	c.quadraticCurveTo(S * 0.43, S * 0.72, S * 0.08, S * 0.6)
	c.fill()
	c.strokeStyle = "rgba(246,232,150,.8)"
	c.lineWidth = S * 0.014
	const plate = (x: number, y: number, rad: number) => {
		c.beginPath()
		for (let i = 0; i <= 6; i++) {
			const a = (i / 6) * 6.2832, px = x + Math.cos(a) * rad * 1.1, py = y + Math.sin(a) * rad * 0.85
			if (i) c.lineTo(px, py); else c.moveTo(px, py)
		}
		c.stroke()
		glow(c, x - rad * 0.25, y - rad * 0.25, rad * 0.7, rad * 0.55, "rgba(255,240,150,.5)", "rgba(255,240,150,0)")
	}
	plate(S * 0.43, S * 0.35, S * 0.11)
	plate(S * 0.24, S * 0.48, S * 0.09)
	plate(S * 0.62, S * 0.47, S * 0.09)
	plate(S * 0.43, S * 0.55, S * 0.085)
	c.strokeStyle = "#e8d79a"
	c.lineWidth = S * 0.035
	c.lineCap = "round"
	c.beginPath()
	c.moveTo(S * 0.09, S * 0.6)
	c.quadraticCurveTo(S * 0.43, S * 0.72, S * 0.76, S * 0.59)
	c.stroke()
	// Flipper.
	c.fillStyle = skin
	c.beginPath()
	c.moveTo(W * 0.52, S * 0.42)
	c.bezierCurveTo(W * 0.68, S * 0.22, W * 0.88, S * 0.34, W * 0.985, S * 0.66)
	c.bezierCurveTo(W * 0.86, S * 0.66, W * 0.66, S * 0.66, W * 0.52, S * 0.58)
	c.fill()
	spots(W * 0.71, S * 0.47, W * 0.13, S * 0.09, 26, 4)
}
