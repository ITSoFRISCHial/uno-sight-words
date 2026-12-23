import { BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, LatheGeometry, Matrix4, SphereGeometry, Vector2, Vector3, Quaternion, Euler } from "three"

/*
 * Reef pieces as vertex-coloured geometry with the light painted in (sun from the upper left), so
 * any number of them merges into a single mesh. Every piece stands on y = 0 and is about 1 tall.
 */
type Paint = (x: number, y: number, z: number, out: Color) => void

/** Non-indexed, position + colour only, ready to merge. */
export const tint = (g: BufferGeometry, paint: Paint | string): BufferGeometry => {
	const flat = g.index ? g.toNonIndexed() : g
	if (flat !== g) g.dispose()
	const p = flat.getAttribute("position"), out = new Float32Array(p.count * 3), c = new Color()
	if (typeof paint === "string") c.set(paint)
	for (let i = 0; i < p.count; i++) {
		if (typeof paint !== "string") paint(p.getX(i), p.getY(i), p.getZ(i), c)
		c.toArray(out, i * 3)
	}
	flat.setAttribute("color", new BufferAttribute(out, 3))
	flat.deleteAttribute("uv")
	flat.deleteAttribute("normal")
	return flat
}

const tmp = new Color()
/** Darker low and away from the sun, brighter on the upper left. */
export const lit = (base: string, high: string, low: string, r: number, h = r): Paint => {
	const b = new Color(base), hi = new Color(high), lo = new Color(low)
	return (x, y, z, c) => {
		const l = Math.max(-1, Math.min(1, (-x * 0.55 + z * 0.3) / r + (y / h - 0.45) * 0.9))
		c.copy(b).lerp(tmp.copy(l > 0 ? hi : lo), Math.abs(l) * 0.8)
	}
}

export const place = (g: BufferGeometry, x: number, y: number, z: number, s: number, rx = 0, ry = 0, rz = 0, sy = s): BufferGeometry =>
	g.applyMatrix4(new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz)), new Vector3(s, sy, s)))

export const rock = (r: () => number, base = "#59708c", high = "#9fb3b0", low = "#2b3760", seg = 18): BufferGeometry => {
	const g = new SphereGeometry(1, seg, Math.round(seg * 0.7))
	const p = g.getAttribute("position"), a = r() * 6, b = r() * 6
	for (let i = 0; i < p.count; i++) {
		const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
		const s = 1 + Math.sin(x * 3.1 + a) * Math.sin(y * 2.7 + b) * 0.17 + Math.sin(z * 5.3 + y * 4 + a) * 0.08
		p.setXYZ(i, x * s, y * s, z * s)
	}
	const paint = lit(base, high, low, 1)
	const moss = new Color("#3f9a84")
	return tint(g, (x, y, z, c) => {
		paint(x, y, z, c)
		const m = Math.sin(x * 4 + a) * Math.sin(z * 4 + b) + y - 0.55
		if (m > 0) c.lerp(moss, Math.min(0.75, m))
	})
}

export const branch = (r: () => number, base: string, high: string, low: string): BufferGeometry[] => {
	const out: BufferGeometry[] = [], paint = lit(base, high, low, 0.6, 1)
	const up = new Vector3(0, 1, 0), q = new Quaternion(), m = new Matrix4(), one = new Vector3(1, 1, 1)
	const grow = (from: Vector3, dir: Vector3, len: number, rad: number, depth: number) => {
		const to = from.clone().addScaledVector(dir, len)
		const c = new CylinderGeometry(rad * 0.78, rad, len, 7, 1, true)
		c.applyMatrix4(m.compose(from.clone().add(to).multiplyScalar(0.5), q.setFromUnitVectors(up, dir), one))
		out.push(tint(c, paint))
		const tip = new SphereGeometry(rad * (depth ? 0.8 : 1.15), 7, 5)
		tip.translate(to.x, to.y, to.z)
		out.push(tint(tip, depth ? paint : (x, y, z, col) => { paint(x, y, z, col); col.lerp(tmp.set("#fff0e0"), 0.35) }))
		if (depth) for (const d of [-1, 1]) {
			const next = dir.clone().add(new Vector3(d * (0.45 + r() * 0.3), 0.35, (r() - 0.5) * 0.6)).normalize()
			grow(to, next, len * (0.75 + r() * 0.15), rad * 0.76, depth - 1)
		}
	}
	for (const d of [-0.6, 0, 0.6]) grow(new Vector3(d * 0.14, 0, 0), new Vector3(d, 1, (r() - 0.5) * 0.4).normalize(), 0.34, 0.085, 2)
	return out
}

export const tubeCoral = (r: () => number, base: string, high: string, low: string): BufferGeometry[] => {
	const out: BufferGeometry[] = []
	for (let i = 0; i < 6; i++) {
		const h = 0.45 + r() * 0.55, w = 0.1 + r() * 0.05, x = (i - 2.5) * 0.15, z = (i % 2) * 0.18, lean = -x * 0.55
		const profile = [[w * 0.8, 0], [w * 0.75, h * 0.3], [w, h * 0.75], [w * 1.25, h], [w * 1.05, h + 0.035], [w * 0.8, h]].map(([a, b]) => new Vector2(a, b))
		out.push(place(tint(new LatheGeometry(profile, 12), lit(base, high, low, w * 1.2, h)), x, 0, z, 1, 0, 0, lean))
		const mouth = new LatheGeometry([new Vector2(w * 0.8, h), new Vector2(w * 0.55, h - 0.08), new Vector2(0, h - 0.1)], 12)
		out.push(place(tint(mouth, low), x, 0, z, 1, 0, 0, lean))
	}
	return out
}

export const brain = (base: string, high: string, low: string): BufferGeometry => {
	const g = new SphereGeometry(0.5, 44, 26, 0, Math.PI * 2, 0, Math.PI * 0.62)
	const paint = lit(base, high, low, 0.5), groove = new Color(low)
	const out = tint(g, (x, y, z, c) => {
		paint(x, y, z, c)
		if (Math.sin(y * 34 + Math.sin(x * 15) * 2.4 + Math.sin(z * 13) * 2.4) > 0.45) c.lerp(groove, 0.5)
	})
	out.translate(0, 0.2, 0)
	out.scale(1, 0.85, 1)
	return out
}

export const starfish = (base: string, dot: string): BufferGeometry[] => {
	const n = 60, pos: number[] = [], out: BufferGeometry[] = []
	const at = (i: number, k: number): [number, number, number] => {
		const a = (i / n) * Math.PI * 2, arm = (0.5 + 0.5 * Math.cos(a * 5)) ** 2.2, rad = (0.3 + arm * 0.7) * k
		return [Math.cos(a) * rad, 0.2 * (1 - k * k), Math.sin(a) * rad]
	}
	for (let i = 0; i < n; i++) for (const [a, b] of [[0, 0.5], [0.5, 1]] as const) {
		const p = at(i, a), q = at(i + 1, a), s = at(i, b), t = at(i + 1, b)
		pos.push(...p, ...t, ...s, ...p, ...q, ...t)
	}
	const g = new BufferGeometry()
	g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3))
	const b = new Color(base), shade = new Color("#8a2f46")
	out.push(tint(g, (x, y, z, c) => { c.copy(b).lerp(shade, Math.max(0, Math.min(0.55, (x - z) * 0.3 + 0.2 - y))) }))
	for (let arm = 0; arm < 5; arm++) for (let k = 1; k <= 3; k++) {
		const a = (arm / 5) * Math.PI * 2, rad = k * 0.21
		const d = new SphereGeometry(0.055 - k * 0.008, 7, 5)
		d.translate(Math.cos(a) * rad, 0.2 * (1 - rad * rad) + 0.01, Math.sin(a) * rad)
		out.push(tint(d, dot))
	}
	return out
}

/** A little fan shell lying flat. */
export const scallop = (base: string, high: string): BufferGeometry => {
	const n = 36, pos: number[] = []
	const rim = (i: number): [number, number, number] => {
		const a = -0.35 + (i / n) * (Math.PI + 0.7), rad = 0.9 + 0.09 * Math.abs(Math.sin((i / n) * Math.PI * 9))
		return [-Math.cos(a) * rad, 0.04 + 0.08 * Math.abs(Math.sin((i / n) * Math.PI * 9)), -Math.sin(a) * rad + 0.4]
	}
	for (let i = 0; i < n; i++) pos.push(0, 0.3, 0.42, ...rim(i), ...rim(i + 1))
	const g = new BufferGeometry()
	g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3))
	const b = new Color(base), h = new Color(high)
	return tint(g, (x, y, z, c) => {
		const a = Math.atan2(0.4 - z, -x)
		c.copy(b).lerp(h, Math.max(0, Math.min(1, Math.sin(a * 16) * 0.5 + 0.35 + y - x * 0.2)))
	})
}

export const pearl = (color = "#f6ecf4"): BufferGeometry => tint(new SphereGeometry(1, 12, 9), lit(color, "#ffffff", "#8f86b8", 1))

/** An open treasure chest, about 1.5 wide. */
export const chest = (r: () => number): BufferGeometry[] => {
	const out: BufferGeometry[] = []
	const wood = lit("#8a4f2a", "#c9854a", "#3f2038", 0.8, 0.7), gold = lit("#e0a92f", "#ffe58a", "#8a5520", 0.8, 0.9)
	const box = (w: number, h: number, d: number, x: number, y: number, z: number, p: Paint) => {
		const g = new BoxGeometry(w, h, d, 6, 3, 2)
		g.translate(x, y, z)
		out.push(tint(g, p))
	}
	box(1.4, 0.55, 0.75, 0, 0.28, 0, wood)
	for (const x of [-0.56, 0.56]) box(0.12, 0.6, 0.8, x, 0.3, 0, gold)
	box(1.46, 0.09, 0.81, 0, 0.56, 0, gold)
	box(0.2, 0.22, 0.05, 0, 0.42, 0.4, gold)
	// Lid thrown open behind.
	const lidParts = [tint(new CylinderGeometry(0.38, 0.38, 1.4, 20, 1, false, 0, Math.PI), wood)]
	for (const x of [-0.56, 0, 0.56]) {
		const band = new CylinderGeometry(0.4, 0.4, 0.1, 20, 1, true, 0, Math.PI)
		band.translate(0, x, 0)
		lidParts.push(tint(band, gold))
	}
	for (const g of lidParts) {
		g.rotateZ(Math.PI / 2)
		g.rotateX(-1.2)
		g.translate(0, 0.86, -0.46)
		out.push(g)
	}
	for (let i = 0; i < 34; i++) {
		const coin = new CylinderGeometry(0.11, 0.11, 0.035, 10)
		const x = (r() - 0.5) * 1.05, z = (r() - 0.5) * 0.5
		out.push(place(tint(coin, i % 3 ? "#f2bd3d" : "#ffe07a"), x, 0.6 + (1 - Math.abs(x) * 1.6) * 0.16 * r(), z, 1, r() * 0.9 - 0.2, 0, r() * 0.7 - 0.35))
	}
	for (let i = 0; i < 4; i++) out.push(place(pearl(i % 2 ? "#f6ecf4" : "#7fe0e8"), (r() - 0.5) * 0.9, 0.74, r() * 0.25, 0.085))
	return out
}
