import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from "three"

/** Hand-painted look from 2D canvas brushes. Seeded, so the treehouse is the same every time. */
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
	return `rgb(${x.map((v, i) => Math.round(v + (y[i]! - v) * t)).join(",")})`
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

const grain = (c: Ctx, r: () => number, x: number, y: number, w: number, h: number, dark: string, light: string, n: number) => {
	c.save()
	c.beginPath()
	c.rect(x, y, w, h)
	c.clip()
	for (let i = 0; i < n; i++) {
		const gx = x + r() * w, bend = (r() - 0.5) * w * 0.16
		c.strokeStyle = r() < 0.62 ? dark : light
		c.globalAlpha = 0.05 + r() * 0.13
		c.lineWidth = 0.8 + r() * 2.6
		const y0 = y + r() * h * 0.7 - h * 0.1, len = h * (0.25 + r() * 0.7)
		c.beginPath()
		c.moveTo(gx, y0)
		c.bezierCurveTo(gx + bend, y0 + len * 0.3, gx - bend, y0 + len * 0.7, gx + bend * 0.4, y0 + len)
		c.stroke()
	}
	c.restore()
	c.globalAlpha = 1
}

/** Vertical boards. `tones` run from dark to light. */
export const boards = (c: Ctx, W: number, H: number, count: number, tones: string[], seed: number, knots = true): void => {
	const r = rng(seed), bw = W / count
	for (let i = 0; i < count; i++) {
		const x = i * bw
		// Two boards end to end per lane, at a staggered joint.
		const joint = H * (0.2 + r() * 0.6)
		for (const [y, h] of [[0, joint], [joint, H - joint]] as const) {
			const k = r() * (tones.length - 1.001), a = Math.floor(k)
			const base = mix(tones[a]!, tones[a + 1]!, k - a)
			c.fillStyle = base
			c.fillRect(x, y, bw + 1, h + 1)
			grain(c, r, x, y, bw, h, "#3d1f0d", "#ffd9a0", 46)
			if (knots && r() < 0.42) {
				const kx = x + bw * (0.3 + r() * 0.4), ky = y + h * (0.2 + r() * 0.6), kr = bw * (0.07 + r() * 0.05)
				for (let q = 5; q > 0; q--) {
					c.globalAlpha = 0.1
					c.fillStyle = "#33170a"
					c.beginPath()
					c.ellipse(kx, ky, kr * q * 0.32, kr * q * 0.62, 0.05, 0, 7)
					c.fill()
				}
				c.globalAlpha = 1
			}
			// Lit left edge, shaded right edge, dark gap.
			c.fillStyle = "rgba(255,224,168,.20)"
			c.fillRect(x + bw * 0.02, y, bw * 0.022, h)
			c.fillStyle = "rgba(48,22,8,.30)"
			c.fillRect(x + bw * 0.93, y, bw * 0.05, h)
			c.fillStyle = "rgba(30,12,4,.75)"
			c.fillRect(x + bw * 0.98, y, bw * 0.022, h)
			c.fillRect(x, y, bw, bw * 0.016)
			for (const nx of [0.2, 0.8]) for (const ny of [y + bw * 0.16, y + h - bw * 0.16]) {
				c.fillStyle = "rgba(40,20,10,.6)"
				c.beginPath()
				c.arc(x + bw * nx, ny, bw * 0.032, 0, 7)
				c.fill()
				c.fillStyle = "rgba(255,226,180,.35)"
				c.beginPath()
				c.arc(x + bw * nx - bw * 0.01, ny - bw * 0.01, bw * 0.013, 0, 7)
				c.fill()
			}
		}
	}
}

/** One round treetop: a dark mass, then leaf dabs that catch the low sun from `sun` (-1 left .. 1 right). */
const crown = (c: Ctx, r: () => number, x: number, y: number, R: number, dark: string, mid: string, lit: string, sun: number, dabs: number) => {
	const lobes: [number, number, number][] = []
	for (let i = 0; i < 13; i++) {
		const a = r() * 6.28, d = Math.sqrt(r()) * R * 0.72
		lobes.push([x + Math.cos(a) * d * 1.1, y + Math.sin(a) * d * 0.8, R * (0.3 + r() * 0.24)])
	}
	c.fillStyle = dark
	for (const [lx, ly, lr] of lobes) { c.beginPath(); c.arc(lx, ly, lr, 0, 7); c.fill() }
	c.fillRect(x - R * 0.9, y, R * 1.8, R * 3)
	lobes.sort((a, b) => a[1] - b[1])
	for (const [lx, ly, lr] of lobes) {
		const g = c.createRadialGradient(lx + sun * lr * 0.45, ly - lr * 0.5, lr * 0.05, lx, ly, lr)
		g.addColorStop(0, mid)
		g.addColorStop(1, dark)
		c.globalAlpha = 0.85
		c.fillStyle = g
		c.beginPath()
		c.arc(lx, ly, lr, 0, 7)
		c.fill()
		for (let i = 0; i < dabs; i++) {
			const a = r() * 6.28, d = Math.sqrt(r()) * lr, dx = Math.cos(a) * d, dy = Math.sin(a) * d
			const facing = (dx * sun * 0.6 - dy) / lr
			c.globalAlpha = 0.28 + r() * 0.4
			c.fillStyle = facing > 0.25 + r() * 0.5 ? lit : facing > -0.25 ? mid : dark
			const s = R * (0.03 + r() * 0.035)
			c.beginPath()
			c.ellipse(lx + dx, ly + dy, s * 1.7, s, r() * 3, 0, 7)
			c.fill()
		}
	}
	c.globalAlpha = 1
}

/** Sky, sun, misty hills and far treetops. `sx` is where the sun is, 0..1; the horizon is 26% down. */
export const farForest = (c: Ctx, W: number, H: number, sx: number): void => {
	const r = rng(7), hy = H * 0.26
	const sky = c.createLinearGradient(0, 0, 0, hy * 1.3)
	sky.addColorStop(0, "#e9a765")
	sky.addColorStop(0.5, "#f5c47c")
	sky.addColorStop(1, "#fbdca0")
	c.fillStyle = sky
	c.fillRect(0, 0, W, H)
	for (let i = 0; i < 16; i++) {
		const x = r() * W, y = r() * hy * 0.8, w = W * (0.05 + r() * 0.12)
		const g = c.createRadialGradient(0, 0, 0, 0, 0, 1)
		g.addColorStop(0, "rgba(255,240,210,.35)")
		g.addColorStop(1, "rgba(255,226,190,0)")
		c.save()
		c.translate(x, y)
		c.scale(w, w * 0.16)
		c.fillStyle = g
		c.fillRect(-1, -1, 2, 2)
		c.restore()
	}
	for (let k = 0; k < 3; k++) {
		c.fillStyle = mix("#e7bb7c", "#a9a463", k / 2.4)
		c.beginPath()
		c.moveTo(0, H)
		for (let x = 0; x <= W; x += W / 60) c.lineTo(x, hy + k * H * 0.028 - Math.sin(x / W * (5 + k * 3) + k * 2.1) * H * 0.02 - Math.sin(x / W * 17 + k) * H * 0.006)
		c.lineTo(W, H)
		c.fill()
	}
	const rows = 7
	for (let row = 0; row < rows; row++) {
		const t = row / (rows - 1), R = H * (0.026 + t * 0.075), y = hy + H * (0.075 + t ** 1.4 * 0.5)
		const haze = (1 - t) * 0.6
		const dark = mix("#2f4a2c", "#c9ab6b", haze), mid = mix("#5f7a35", "#dcbb74", haze), lit = mix("#c3a748", "#f6d68c", haze)
		for (let x = -R; x < W + R; x += R * (1.15 + r() * 0.5)) {
			const side = Math.sign(sx * W - x) || 1
			crown(c, r, x, y + (r() - 0.5) * R * 0.7, R * (0.85 + r() * 0.4), dark, mid, lit, side, 20)
		}
		// Mist settles between rows.
		const g = c.createLinearGradient(0, y + R * 0.2, 0, y + R * 2)
		g.addColorStop(0, "rgba(248,212,142,0)")
		g.addColorStop(1, `rgba(248,206,136,${0.42 * (1 - t) + 0.05})`)
		c.fillStyle = g
		c.fillRect(0, y + R * 0.2, W, R * 1.8)
	}
	const g = c.createRadialGradient(sx * W, hy * 0.72, 0, sx * W, hy * 0.72, H * 0.62)
	g.addColorStop(0, "rgba(255,250,224,1)")
	g.addColorStop(0.09, "rgba(255,246,208,.95)")
	g.addColorStop(0.14, "rgba(255,232,164,.55)")
	g.addColorStop(0.45, "rgba(255,206,120,.24)")
	g.addColorStop(1, "rgba(255,190,100,0)")
	c.fillStyle = g
	c.fillRect(0, 0, W, H)
}

/** Nearer treetops on a transparent ground, for parallax. */
export const nearForest = (c: Ctx, W: number, H: number, sx: number): void => {
	const r = rng(23)
	for (let row = 0; row < 2; row++) {
		const R = H * (0.2 + row * 0.07), y = H * (0.36 + row * 0.33)
		for (let x = -R * 0.4; x < W + R; x += R * (1.2 + r() * 0.35)) {
			// Dip in the middle keeps the area behind the cards open and calm.
			const mid = 1 - Math.min(1, Math.abs(x / W - 0.5) * 2.4)
			crown(c, r, x, y + mid * H * 0.24 + (r() - 0.5) * R * 0.3, R * (0.85 + r() * 0.3),
				mix("#1f3a28", "#6f7a45", 0.32 - row * 0.2), mix("#4c6a30", "#a99a50", 0.32 - row * 0.2), mix("#b8983c", "#e0bd68", 0.3 - row * 0.15), Math.sign(sx * W - x) || 1, 44)
		}
	}
}

/** A leafy bough hanging in from a top corner. Origin is the top left. */
export const bough = (c: Ctx, W: number, H: number, seed: number): void => {
	const r = rng(seed)
	const leaf = (x: number, y: number, s: number, a: number, col: string, vein: string) => {
		c.save()
		c.translate(x, y)
		c.rotate(a)
		c.fillStyle = col
		c.beginPath()
		c.moveTo(0, 0)
		c.bezierCurveTo(s * 0.5, -s * 0.52, s * 1.1, -s * 0.36, s * 1.5, 0)
		c.bezierCurveTo(s * 1.1, s * 0.36, s * 0.5, s * 0.52, 0, 0)
		c.fill()
		c.strokeStyle = vein
		c.lineWidth = s * 0.05
		c.beginPath()
		c.moveTo(s * 0.1, 0)
		c.lineTo(s * 1.3, 0)
		c.stroke()
		c.restore()
	}
	const stems: [number, number][][] = []
	for (let i = 0; i < 6; i++) {
		const a = 0.1 + i * 0.26 + r() * 0.1, len = W * (0.9 - Math.abs(i - 1.2) * 0.1)
		const pts: [number, number][] = []
		for (let t = 0; t <= 1.001; t += 0.07) pts.push([Math.cos(a) * len * t, Math.sin(a) * len * t * (H / W) + t * t * H * 0.12])
		stems.push(pts)
		c.strokeStyle = "#3b2413"
		c.lineCap = "round"
		pts.forEach(([x, y], k) => {
			if (!k) return
			c.lineWidth = W * 0.024 * (1.1 - k / pts.length)
			c.beginPath()
			c.moveTo(pts[k - 1]![0], pts[k - 1]![1])
			c.lineTo(x, y)
			c.stroke()
		})
	}
	for (const layer of [0, 1, 2]) for (const pts of stems) pts.forEach(([x, y], k) => {
		if (k < 1) return
		const t = k / pts.length
		for (let j = 0; j < 3; j++) {
			const tone = r()
			const col = layer === 0 ? mix("#16301f", "#27482a", tone) : layer === 1 ? mix("#2c5230", "#4c7434", tone) : mix("#5f8238", "#c0a645", tone * tone)
			if (layer === 2 && r() < 0.5) continue
			leaf(x + (r() - 0.5) * W * 0.09, y + (r() - 0.5) * H * 0.09, W * (0.062 - t * 0.02) * (0.8 + r() * 0.5), Math.atan2(y, x) + (r() - 0.5) * 2.6, col, layer === 2 ? "rgba(255,240,170,.35)" : "rgba(0,0,0,.18)")
		}
	})
}

/** Bark wrapped round a post; the lit side is baked in at u = 0.25 .. 0.5 of the circumference. */
export const bark = (c: Ctx, W: number, H: number): void => {
	const r = rng(41)
	c.fillStyle = "#6b4427"
	c.fillRect(0, 0, W, H)
	for (let i = 0; i < 260; i++) {
		const x = r() * W, y = r() * H, len = H * (0.05 + r() * 0.2)
		c.strokeStyle = r() < 0.6 ? "#38200f" : "#a87a48"
		c.globalAlpha = 0.2 + r() * 0.35
		c.lineWidth = 1 + r() * 5
		c.beginPath()
		c.moveTo(x, y)
		c.bezierCurveTo(x + (r() - 0.5) * 14, y + len * 0.3, x + (r() - 0.5) * 14, y + len * 0.7, x + (r() - 0.5) * 8, y + len)
		c.stroke()
	}
	c.globalAlpha = 1
}

/** Coiled rope mat with a woven band: calm, so the pile on top stays the brightest thing. */
export const mat = (c: Ctx, W: number, H: number): void => {
	const r = rng(77)
	c.translate(W / 2, H / 2)
	const rx = W * 0.47, ry = H * 0.455
	c.save()
	c.shadowColor = "rgba(30,12,2,.75)"
	c.shadowBlur = W * 0.022
	c.shadowOffsetX = W * 0.008
	c.shadowOffsetY = W * 0.012
	c.fillStyle = "#ab8450"
	c.beginPath()
	c.ellipse(0, 0, rx, ry, 0, 0, 7)
	c.fill()
	c.restore()
	const coils = 15, step = ry / (coils + 0.4)
	for (let k = 0; k < coils; k++) {
		const a = rx - (k + 0.5) * step, b = ry - (k + 0.5) * step
		const band = k === 1 || k === 2 ? ["#2f6a68", "#3f807b"] : k === 4 ? ["#b4532f", "#c4683d"] : ["#b48b55", "#c79f67"]
		c.lineWidth = step * 0.96
		c.strokeStyle = band[0]!
		c.beginPath()
		c.ellipse(0, 0, a, b, 0, 0, 7)
		c.stroke()
		const n = Math.round((a + b) * 3.1416 / (step * 0.62))
		for (let i = 0; i < n; i++) {
			const t = (i / n) * Math.PI * 2, x = Math.cos(t) * a, y = Math.sin(t) * b, tan = Math.atan2(Math.cos(t) * b, -Math.sin(t) * a)
			c.save()
			c.translate(x, y)
			c.rotate(tan + 0.55)
			c.globalAlpha = 0.55 + r() * 0.3
			c.fillStyle = band[1]!
			c.beginPath()
			c.ellipse(0, -step * 0.04, step * 0.4, step * 0.15, 0, 0, 7)
			c.fill()
			c.restore()
		}
		if (k === coils - 1) continue
		c.globalAlpha = 0.4
		c.lineWidth = step * 0.1
		c.strokeStyle = "#3a210e"
		c.beginPath()
		c.ellipse(0, 0, a - step * 0.5, b - step * 0.5, 0, 0, 7)
		c.stroke()
		c.globalAlpha = 1
	}
}

/** Blurred leaf shadows, white = sun. Tiles. */
export const dapple = (c: Ctx, W: number, H: number): void => {
	const r = rng(99)
	c.fillStyle = "#000"
	c.fillRect(0, 0, W, H)
	for (let i = 0; i < 44; i++) {
		const x = r() * W, y = r() * H, s = W * (0.03 + r() * 0.08)
		for (const ox of [-W, 0, W]) for (const oy of [-H, 0, H]) {
			const g = c.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, s)
			g.addColorStop(0, "rgba(255,255,255,.55)")
			g.addColorStop(0.55, "rgba(255,255,255,.28)")
			g.addColorStop(1, "rgba(255,255,255,0)")
			c.fillStyle = g
			c.fillRect(x + ox - s, y + oy - s, s * 2, s * 2)
		}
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

/** Slanting beams from a window at the top. */
export const beams = (c: Ctx, W: number, H: number): void => {
	const r = rng(5)
	c.filter = `blur(${W * 0.012}px)`
	for (let i = 0; i < 7; i++) {
		const x = W * (0.08 + i * 0.11 + r() * 0.04), w = W * (0.025 + r() * 0.05), spread = 1.7
		const g = c.createLinearGradient(0, 0, 0, H)
		g.addColorStop(0, `rgba(255,255,255,${0.3 + r() * 0.4})`)
		g.addColorStop(0.9, "rgba(255,255,255,0)")
		c.fillStyle = g
		c.beginPath()
		c.moveTo(x, 0)
		c.lineTo(x + w, 0)
		c.lineTo(x + w * spread + W * 0.16, H)
		c.lineTo(x + W * 0.16 - w * 0.4, H)
		c.fill()
	}
	c.filter = "none"
}
