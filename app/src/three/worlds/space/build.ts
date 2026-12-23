import {
	AdditiveBlending, BufferAttribute, BufferGeometry, CircleGeometry, Color, DoubleSide, Euler, Group, IcosahedronGeometry,
	InstancedMesh, LatheGeometry, type Material, Matrix4, Mesh, MeshBasicMaterial, OctahedronGeometry, PlaneGeometry, Points, Quaternion,
	ShaderMaterial, SphereGeometry, type Texture, TorusGeometry, Vector2, Vector3,
} from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"
import { DECK_X, type Framing, PILE_X, PITCH, project, type TableLayout } from "../../layout"
import type { Quality } from "../types"
import { alien, arm, astronaut, domeFrame, earth, moonlet, moonscape, pad, paint, plates, ringed, rng, rocket, sky, softDot, starDot } from "./paint"

/*
 * Composed like a stage set: `spot(px, py, depth)` is the point that appears at a given pixel of the
 * normal view, so planets, friends and lamps frame the deck at any screen shape.
 */
const SIN = Math.sin(PITCH), COS = Math.cos(PITCH)
const CAM = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -PITCH)
const ZAXIS = new Vector3(0, 0, 1)

const spotFor = (f: Framing) => (px: number, py: number, depth: number): Vector3 => new Vector3(
	((px - f.cx) * depth) / f.focal,
	f.dist * SIN - depth * SIN + ((f.cy - py) * depth * COS) / f.focal,
	f.dist * COS - depth * COS - ((f.cy - py) * depth * SIN) / f.focal,
)

/** Flattens a geometry to position + painted vertex colour, ready to merge. */
const tint = (g: BufferGeometry, color: string | ((x: number, y: number, z: number) => Color)): BufferGeometry => {
	const flat = g.index ? g.toNonIndexed() : g
	if (flat !== g) g.dispose()
	const p = flat.getAttribute("position"), out = new Float32Array(p.count * 3), c = new Color()
	for (let i = 0; i < p.count; i++) {
		if (typeof color === "string") c.set(color); else c.copy(color(p.getX(i), p.getY(i), p.getZ(i)))
		c.toArray(out, i * 3)
	}
	flat.setAttribute("color", new BufferAttribute(out, 3))
	flat.deleteAttribute("uv")
	flat.deleteAttribute("normal")
	return flat
}
/** Painted form shading: light from the upper left. */
const shaded = (base: string, lit: string, dark: string, r: number) => {
	const b = new Color(base), l = new Color(lit), d = new Color(dark), out = new Color()
	return (x: number, _y: number, z: number) => {
		const k = Math.max(-1, Math.min(1, (-x * 0.75 + z * 0.45) / r))
		return out.copy(b).lerp(k > 0 ? l : d, Math.abs(k) * 0.8)
	}
}
const merge = (parts: BufferGeometry[]) => {
	const m = mergeGeometries(parts)
	parts.forEach(p => p.dispose())
	return m
}
const lathe = (pts: [number, number][], seg: number) => new LatheGeometry(pts.map(([x, y]) => new Vector2(x, y)), seg)

/** A deck beacon: tapered pillar, glowing collars and a lamp orb. Origin at the orb. */
const beacon = (): BufferGeometry => {
	const metal = shaded("#57508c", "#b0a6e0", "#241f4c", 0.3)
	const parts = [
		tint(lathe([[0.3, -5], [0.2, -3], [0.15, -0.5], [0.24, -0.42], [0.27, -0.3], [0.12, -0.24], [0, -0.24]], 18), metal),
		tint(new SphereGeometry(0.27, 18, 14), (x, y, z) => new Color("#3fc9c0").lerp(new Color("#e8fffa"), Math.max(0, 1 - Math.hypot(x + 0.09, y - 0.09, z - 0.22) * 2.6))),
		tint(lathe([[0.14, 0.23], [0.2, 0.25], [0.13, 0.33], [0.03, 0.37], [0.02, 0.56], [0, 0.56]], 14), metal),
	]
	const tip = new SphereGeometry(0.06, 10, 8)
	tip.translate(0, 0.58, 0)
	parts.push(tint(tip, "#ff9f8f"))
	const halo = new TorusGeometry(0.4, 0.025, 6, 32)
	halo.rotateX(Math.PI / 2 - 0.35)
	parts.push(tint(halo, shaded("#f2c46d", "#fff0c4", "#a5713c", 0.4)))
	for (const [y, rad] of [[-0.9, 0.165], [-1.7, 0.19]] as const) {
		const ring = new TorusGeometry(rad, 0.035, 6, 20)
		ring.rotateX(Math.PI / 2)
		ring.translate(0, y, 0)
		parts.push(tint(ring, "#6fe8da"))
	}
	return merge(parts)
}

/** Festive cord of little paper stars and moons from a to b. */
const garland = (a: Vector3, b: Vector3, sag: number, size: number): { geo: BufferGeometry; lights: Vector3[] } => {
	const pos: number[] = [], col: number[] = [], loose: number[] = [], lights: Vector3[] = []
	const tones = ["#ffcf6b", "#ff9d9a", "#7fe0d2", "#c6a8ff", "#fff0c8"].map(c => new Color(c))
	const at = (t: number) => a.clone().lerp(b, t).add(new Vector3(0, -sag * 4 * t * (1 - t), 0))
	const v = (p: Vector3, c: Color, l: number) => { pos.push(p.x, p.y, p.z); col.push(c.r, c.g, c.b); loose.push(l) }
	const n = Math.max(6, Math.round(a.distanceTo(b) / (size * 3.1)))
	const cord = new Color("#9f93d4"), h = new Vector3(0, size * 0.09, 0)
	for (let i = 0; i < n * 4; i++) {
		const p = at(i / (n * 4)), q = at((i + 1) / (n * 4))
		v(p, cord, 0); v(q, cord, 0); v(p.clone().add(h), cord, 0)
		v(q, cord, 0); v(q.clone().add(h), cord, 0); v(p.clone().add(h), cord, 0)
	}
	for (let i = 0; i < n; i++) {
		const mid = at((i + 0.5) / n).add(new Vector3(0, -size * 0.95, 0)), k = tones[i % tones.length]!
		const heart = k.clone().lerp(new Color("#ffffff"), 0.55)
		const point = (j: number) => {
			const ang = (j / 10) * Math.PI * 2 + Math.PI / 2 + (i % 2 ? 0.18 : -0.18), rr = size * (j % 2 ? 0.48 : 1)
			return mid.clone().add(new Vector3(Math.cos(ang) * rr, Math.sin(ang) * rr, 0))
		}
		for (let j = 0; j < 10; j++) { v(mid, heart, 1); v(point(j), k, 1); v(point(j + 1), k, 1) }
		lights.push(mid)
	}
	const geo = new BufferGeometry()
	geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3))
	geo.setAttribute("color", new BufferAttribute(new Float32Array(col), 3))
	geo.setAttribute("aLoose", new BufferAttribute(new Float32Array(loose), 1))
	return { geo, lights }
}

type Glow = { p: Vector3; size: number; color: string; seed: number }
const glowPoints = (points: Glow[], drift: number, tex: Texture, low = 0.62): Points<BufferGeometry, ShaderMaterial> => {
	const g = new BufferGeometry(), n = points.length
	const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), dat = new Float32Array(n * 2)
	points.forEach(({ p, size, color, seed }, i) => { p.toArray(pos, i * 3); new Color(color).toArray(col, i * 3); dat[i * 2] = size; dat[i * 2 + 1] = seed })
	g.setAttribute("position", new BufferAttribute(pos, 3))
	g.setAttribute("color", new BufferAttribute(col, 3))
	g.setAttribute("aData", new BufferAttribute(dat, 2))
	const m = new Points(g, new ShaderMaterial({
		transparent: true, depthWrite: false, blending: AdditiveBlending, vertexColors: true,
		uniforms: { uTime: { value: 0 }, uTex: { value: tex }, uScale: { value: 1 }, uDrift: { value: drift }, uLow: { value: low } },
		vertexShader: /* glsl */ `
		attribute vec2 aData; uniform float uTime, uScale, uDrift, uLow; varying vec4 vC;
		void main() {
			vec3 p = position; float s = aData.y * 6.2831853;
			p += uDrift * vec3(sin(uTime * 0.21 + s * 3.0), sin(uTime * 0.27 + s * 5.0) * 0.7, cos(uTime * 0.17 + s * 7.0));
			float tw = uLow + (1.0 - uLow) * sin(uTime * (0.6 + aData.y * 1.4) + s * 9.0);
			vC = vec4(color, tw);
			vec4 mv = modelViewMatrix * vec4(p, 1.0);
			gl_Position = projectionMatrix * mv;
			gl_PointSize = aData.x * uScale / -mv.z;
		}`,
		fragmentShader: /* glsl */ `
		uniform sampler2D uTex; varying vec4 vC;
		void main() { gl_FragColor = vec4(vC.rgb, texture2D(uTex, gl_PointCoord).a * vC.a);
			#include <colorspace_fragment>
		}`,
	}))
	m.frustumCulled = false
	return m
}

export type Space = { group: Group; update: (t: number, pixelRatio: number) => void; dispose: () => void }

export const buildSpace = (layout: TableLayout, quality: Quality): Space => {
	const f = layout.home, W = f.width, H = f.height, top = layout.insets.top
	const spot = spotFor(f), group = new Group()
	const trash: { dispose: () => void }[] = []
	const keep = <T extends { dispose: () => void }>(x: T): T => { trash.push(x); return x }
	const add = <M extends Material>(g: BufferGeometry, m: M) => {
		keep(g)
		keep(m)
		const mesh = new Mesh(g, m)
		group.add(mesh)
		return mesh
	}
	const T = layout.table, wide = W > H, short = wide && H < 520, r = rng(5)
	const px = f.focal / f.dist
	/** Screen y of the far table edge. */
	const edge = project(f, 0, 0, T.cz - T.rz).y
	const horizon = Math.max(top + (wide ? 70 : 62), edge * 0.8)
	const sharp = quality ? 2 : 1

	/** A painted card facing the camera, `w` x `h` screen pixels centred on (x, y). */
	const sprite = (tex: Texture, x: number, y: number, w: number, h: number, depth: number, order: number) => {
		keep(tex)
		const m = add(new PlaneGeometry((w * depth) / f.focal, (h * depth) / f.focal), new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }))
		m.position.copy(spot(x, y, depth))
		m.quaternion.copy(CAM)
		m.renderOrder = order
		return m
	}
	/** Remembers where a sprite rests, so it can drift by screen pixels without allocating. */
	const floater = (m: Mesh, depth: number) => {
		const home = m.position.clone(), k = depth / f.focal
		return (dx: number, dy: number) => { m.position.set(home.x + dx * k, home.y + dy * k * COS, home.z - dy * k * SIN) }
	}

	// --- sky and moon, painted in screen pixels well past the edges ------------
	const bx = W * 0.3, by0 = H * 0.3, fullW = W + bx * 2, fullH = H * 1.6 + by0
	const res = Math.min(sharp * 0.9, (quality ? 2048 : 1024) / Math.max(fullW, fullH))
	const backdrop = (draw: (c: CanvasRenderingContext2D) => void, y0: number) =>
		keep(paint(fullW * res, (fullH - y0 - by0) * res, c => { c.scale(res, res); c.translate(bx, -y0); draw(c) }))
	const skyTex = backdrop(c => sky(c, W, H, horizon), -by0)
	const far = add(new PlaneGeometry((fullW * 40) / f.focal, (fullH * 40) / f.focal), new MeshBasicMaterial({ map: skyTex }))
	far.position.copy(spot(W / 2, -by0 + fullH / 2, 40))
	far.quaternion.copy(CAM)

	// --- planets (behind the moon's mountains) ----------------------------------
	const band = horizon - top
	const R = wide ? Math.min(W * 0.078, H * 0.12) : W * 0.13
	const planetY = top + (wide ? R * 0.55 : band * 0.2)
	const big = sprite(paint(R * 5.9 * sharp, R * 4.12 * sharp, ringed), W * (wide ? 0.2 : 0.15), planetY, R * 4.2, R * 2.94, 30, -8)
	const bigMove = floater(big, 30)
	const eR = R * 0.6
	const home = sprite(paint(eR * 2.8 * sharp, eR * 2.8 * sharp, earth), W * (wide ? 0.82 : 0.85), top + (wide ? R * 0.52 : band * 0.2), eR * 2.78, eR * 2.78, 28, -8)
	const homeMove = floater(home, 28)
	const mR = R * 0.28
	const tiny = sprite(paint(mR * 3 * sharp, mR * 3 * sharp, moonlet), W * (wide ? 0.575 : 0.37), top + (wide ? 26 : -2), mR * 2.78, mR * 2.78, 32, -8)
	const tinyMove = floater(tiny, 32)

	// --- moon surface -----------------------------------------------------------
	const outline: [number, number][] = []
	const rim = (a: number, k: number): [number, number] => {
		const c = Math.cos(a), s = Math.sin(a), e = 0.86
		return [Math.sign(c) * Math.abs(c) ** e * T.rx * k, T.cz + Math.sign(s) * Math.abs(s) ** e * T.rz * k]
	}
	for (let i = 0; i < 64; i++) {
		const [x, z] = rim((i / 64) * Math.PI * 2, 1.01)
		const p = project(f, x, 0, Math.min(z, f.dist * COS * 0.7))
		outline.push([p.x, p.y])
	}
	const groundY = horizon - 50
	const ground = backdrop(c => moonscape(c, W, H, horizon, outline), groundY)
	const gh = fullH - groundY - by0
	const moon = add(new PlaneGeometry((fullW * 24) / f.focal, (gh * 24) / f.focal), new MeshBasicMaterial({ map: ground, transparent: true, depthWrite: false }))
	moon.position.copy(spot(W / 2, groundY + gh / 2, 24))
	moon.quaternion.copy(CAM)
	moon.renderOrder = -6

	// --- friends ------------------------------------------------------------------
	const as = wide ? Math.min(128, H * 0.15) : Math.min(72, W * 0.18)
	const ax = W * (short ? 0.738 : wide ? 0.685 : 0.61), ay = top + (short ? as * 0.3 : wide ? as * 0.44 : 6)
	const body = sprite(paint(as * sharp, as * 1.2 * sharp, astronaut), ax, ay, as, as * 1.2, 20, -4)
	const bodyMove = floater(body, 20)
	// The arm turns about its shoulder.
	const aw = as * 0.55, k20 = 20 / f.focal
	const armTex = keep(paint(aw * sharp * 1.5, aw * sharp * 1.5, arm))
	const armGeo = new PlaneGeometry(aw * k20, aw * k20)
	armGeo.translate((0.5 - 0.2) * aw * k20, (0.84 - 0.5) * aw * k20, 0)
	const wave = add(armGeo, new MeshBasicMaterial({ map: armTex, transparent: true, depthWrite: false }))
	wave.position.copy(spot(ax + as * 0.11, ay + as * 0.06, 20))
	wave.quaternion.copy(CAM)
	wave.renderOrder = -3
	const waveMove = floater(wave, 20)

	const gs = wide ? Math.min(108, H * 0.12) : 66
	const gx = W * (short ? 0.1 : wide ? 0.405 : 0.915), gy = short ? horizon + H * 0.07 : wide ? top + 38 : horizon + 4
	const pal = sprite(paint(gs * sharp, gs * 0.85 * sharp, alien), gx, gy, gs, gs * 0.85, 18, -3)
	const palMove = floater(pal, 18)

	const rs = wide ? Math.min(118, W * 0.08) : 62
	const ship = sprite(paint(rs * sharp, rs * 0.5 * sharp, rocket), 0, 0, rs, rs * 0.5, 26, -5)
	const shipY = top + (wide ? 56 : 14), k26 = 26 / f.focal
	const shipBase = spot(0, shipY, 26)
	const turn = new Quaternion()
	const fly = (t: number) => {
		const u = ((t + 3.1) / 16) % 1, v = u / 0.66
		ship.visible = v < 1
		const arc = wide ? 30 : 16
		const x = -rs + v * (W + rs * 2), up = Math.sin(v * Math.PI) * arc
		ship.position.set(shipBase.x + x * k26, shipBase.y + up * k26 * COS, shipBase.z - up * k26 * SIN)
		ship.quaternion.copy(CAM).multiply(turn.setFromAxisAngle(ZAXIS, Math.atan2(Math.cos(v * Math.PI) * arc * Math.PI, W + rs * 2)))
	}

	// --- stars --------------------------------------------------------------------
	const twinkle = keep(paint(64, 64, starDot))
	const dot = keep(paint(64, 64, softDot))
	const stars = glowPoints(Array.from({ length: quality === 2 ? 70 : 40 }, () => ({
		p: spot(r() * W * 1.1 - W * 0.05, r() * r() * (horizon - 18), 34), size: 5 + r() * r() * 17, color: r() < 0.3 ? "#ffe2ae" : "#e6edff", seed: r(),
	})), 0, twinkle)
	keep(stars.geometry); keep(stars.material)
	stars.renderOrder = -9
	group.add(stars)

	// --- beacons at the sides, star garland, dome frame ----------------------------
	const dPost = 9.2, lampPx = wide ? Math.min(50, H * 0.062) : 23
	const post = beacon()
	const beacons: Vector3[] = [], posts: BufferGeometry[] = []
	const upright = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.3)
	for (const sx of [W * (wide ? 0.022 : 0.012), W * (wide ? 0.978 : 0.988)]) {
		const at = spot(sx, wide ? top + H * 0.14 : horizon - 4, dPost)
		posts.push(post.clone().applyMatrix4(new Matrix4().compose(at, upright, new Vector3().setScalar(((lampPx / 0.54) * dPost) / f.focal))))
		beacons.push(at)
	}
	post.dispose()
	add(merge(posts), new MeshBasicMaterial({ vertexColors: true }))
	const sway = keep(new ShaderMaterial({
		side: DoubleSide, vertexColors: true, uniforms: { uTime: { value: 0 } },
		vertexShader: /* glsl */ `
		attribute float aLoose; uniform float uTime; varying vec3 vC;
		void main() {
			vC = color; vec3 p = position;
			p.x += sin(uTime * 1.1 + floor(p.x * 1.6)) * aLoose * 0.025;
			gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
		}`,
		fragmentShader: /* glsl */ `varying vec3 vC; void main() { gl_FragColor = vec4(vC * 0.92, 1.0);
			#include <colorspace_fragment>
		}`,
	}))
	const fs = ((wide ? Math.min(13, H * 0.015) : 7.5) * dPost) / f.focal
	const cord = garland(spot(-W * 0.03, top - (wide ? 48 : 44), dPost - 0.8), spot(W * 1.03, top - (wide ? 48 : 44), dPost - 0.8), ((wide ? 34 : 30) * dPost) / f.focal, fs)
	const flags = add(cord.geo, sway)
	flags.frustumCulled = false

	const halos: Glow[] = cord.lights.map((p, i) => ({ p, size: wide ? 46 : 26, color: "#8f6a46", seed: (i * 0.37) % 1 }))
	for (const [i, p] of beacons.entries()) halos.push({ p, size: lampPx * 5.2, color: "#3fd8c8", seed: 0.2 + i * 0.4 })
	const lamps = glowPoints(halos, 0, dot, 0.82)
	keep(lamps.geometry); keep(lamps.material)
	lamps.renderOrder = 3
	group.add(lamps)

	const frameW = W * 1.3, frameH = top + H * 0.4, frameRes = Math.min(sharp, 2048 / frameW)
	const frame = keep(paint(frameW * frameRes, (frameH + 40) * frameRes, c => {
		c.scale(frameRes, frameRes)
		c.translate(W * 0.15, 40)
		domeFrame(c, W, H, top, wide ? H * 0.11 : Math.max(46, band))
	}))
	sprite(frame, W / 2, (frameH - 40) / 2, frameW, frameH + 40, 7, 2)

	// --- floating moon rocks --------------------------------------------------------
	const rockGeo = new IcosahedronGeometry(1, 2)
	const rp = rockGeo.getAttribute("position")
	for (let i = 0; i < rp.count; i++) {
		const x = rp.getX(i), y = rp.getY(i), z = rp.getZ(i)
		const s = 1 + Math.sin(x * 3.1 + y * 2.3) * 0.16 + Math.sin(z * 4.7 - x * 2) * 0.12
		rp.setXYZ(i, x * s, y * s * 0.78, z * s)
	}
	const lit = shaded("#776aa8", "#d3c4f0", "#322a63", 1)
	const rock = tint(rockGeo, (x, y, z) => {
		const c = lit(x, y, z - y * 0.6)
		const pit = Math.sin(x * 7) * Math.sin(y * 8 + 1) * Math.sin(z * 6 + 2)
		return pit > 0.35 ? c.multiplyScalar(0.68) : c
	})
	const places: [number, number, number, number][] = wide
		? [[0.085, top + H * 0.075, 16, 0.3], [0.105, top + H * 0.11, 7, 0.7], [0.92, top + H * 0.2, 17, 0.1], [0.895, top + H * 0.235, 7, 0.5], [0.345, top + 12, 8, 0.9], [0.985, H * 0.56, 15, 0.4]]
		: [[0.05, horizon - 44, 11, 0.3], [0.955, horizon - 40, 9, 0.7], [0.3, top + 16, 6, 0.1], [0.67, horizon - 8, 7, 0.5]]
	const rocks = keep(new InstancedMesh(keep(rock), keep(new MeshBasicMaterial({ vertexColors: true })), places.length))
	rocks.frustumCulled = false
	group.add(rocks)
	const dRock = 12
	const stones = places.map(([x, y, s, seed]) => ({ at: spot(x * W, y, dRock), s: (s * dRock) / f.focal, seed }))
	const m4 = new Matrix4(), eu = new Euler(), qu = new Quaternion(), sc = new Vector3(), at = new Vector3()
	const drift = (t: number) => {
		for (let i = 0; i < stones.length; i++) {
			const s = stones[i]!
			at.copy(s.at)
			at.y += Math.sin(t * 0.45 + s.seed * 9) * s.s * 0.3
			rocks.setMatrixAt(i, m4.compose(at, qu.setFromEuler(eu.set(s.seed * 5 + t * 0.06, s.seed * 11 + t * 0.09, s.seed * 2)), sc.setScalar(s.s)))
		}
		rocks.instanceMatrix.needsUpdate = true
	}

	// --- the deck ----------------------------------------------------------------
	const seg = 96, tv: number[] = [], tr: number[] = [], ta: number[] = [], ti: number[] = []
	tv.push(0, 0, T.cz); tr.push(0); ta.push(0)
	const loops = [[0.55, 0, 0.55], [0.9, 0, 0.9], [1, 0, 1], [1.012, -0.04, 1.06], [1.012, -0.32, 1.2]] as const
	for (const [k, y, v] of loops) for (let i = 0; i <= seg; i++) {
		const [x, z] = rim((i / seg) * Math.PI * 2, k)
		tv.push(x, y, z); tr.push(v); ta.push(i / seg)
	}
	const n = seg + 1
	for (let i = 0; i < seg; i++) {
		ti.push(0, 2 + i, 1 + i)
		for (let q = 0; q < loops.length - 1; q++) { const a = 1 + q * n + i, b = a + 1; ti.push(a, b, a + n, b, b + n, a + n) }
	}
	const deckGeo = new BufferGeometry()
	deckGeo.setAttribute("position", new BufferAttribute(new Float32Array(tv), 3))
	deckGeo.setAttribute("aR", new BufferAttribute(new Float32Array(tr), 1))
	deckGeo.setAttribute("aA", new BufferAttribute(new Float32Array(ta), 1))
	deckGeo.setIndex(ti)
	const plateTex = keep(paint(886, 512, plates, true))
	plateTex.anisotropy = 8
	const deckMat = new ShaderMaterial({
		side: DoubleSide,
		uniforms: { uMap: { value: plateTex }, uTime: { value: 0 }, uSize: { value: new Vector3(T.rx, T.rz, T.cz) } },
		vertexShader: /* glsl */ `attribute float aR, aA; varying vec3 vP; varying float vR, vA; void main() { vP = position; vR = aR; vA = aA; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
		fragmentShader: /* glsl */ `
		uniform sampler2D uMap; uniform float uTime; uniform vec3 uSize; varying vec3 vP; varying float vR, vA;
		float line(float at, float w) { float d = abs(vR - at); return 1.0 - smoothstep(w * 0.6, w, d); }
		void main() {
			vec3 c = texture2D(uMap, vP.xz * vec2(1.0 / 4.33, -0.4)).rgb;
			vec2 n = vec2(vP.x / uSize.x, (vP.z - uSize.z) / uSize.y);
			// Rose light from the nebula at the far left, teal from the right, cool dusk near your hand.
			vec2 a = n - vec2(-0.45, -0.6), b = n - vec2(0.75, -0.25);
			c *= mix(vec3(0.54, 0.54, 0.72), vec3(0.96, 0.92, 1.0), exp(-dot(n - vec2(0.0, -0.35), n - vec2(0.0, -0.35)) * 1.6));
			c += vec3(0.20, 0.055, 0.11) * exp(-dot(a, a) * 2.6) + vec3(0.015, 0.09, 0.09) * exp(-dot(b, b) * 3.0);
			// Trim: an inlaid channel with a slow travelling glow, a brass lip and a lit side.
			float run = 0.72 + 0.28 * sin(vA * 62.83 - uTime * 0.9);
			vec3 teal = vec3(0.16, 0.86, 0.76);
			c = mix(c, vec3(0.030, 0.028, 0.10), line(0.918, 0.02));
			c = mix(c, teal * run * 0.82, line(0.918, 0.0055));
			c += teal * exp(-pow((vR - 0.918) * 34.0, 2.0)) * 0.09 * run;
			c = mix(c, vec3(0.16, 0.14, 0.35), smoothstep(0.952, 0.958, vR));
			c = mix(c, vec3(0.46, 0.40, 0.68), line(0.993, 0.009) * smoothstep(0.8, -0.5, n.y));
			if (vR > 1.001) {
				c = mix(vec3(0.085, 0.07, 0.22), vec3(0.028, 0.022, 0.085), smoothstep(1.04, 1.2, vR));
				float win = step(0.55, fract(vA * 72.0)) * (1.0 - smoothstep(0.018, 0.026, abs(vR - 1.11)));
				c = mix(c, vec3(1.0, 0.62, 0.27), win);
			}
			gl_FragColor = vec4(c, 1.0);
			#include <colorspace_fragment>
		}`,
	})
	add(deckGeo, deckMat)

	const padTex = keep(paint(quality ? 1024 : 512, quality ? 760 : 380, pad))
	padTex.anisotropy = 8
	const mat = add(new PlaneGeometry(4.35, 3.23), new MeshBasicMaterial({ map: padTex, transparent: true, depthWrite: false }))
	mat.rotation.x = -Math.PI / 2
	mat.position.set((PILE_X + DECK_X) / 2, 0.004, 0.02)
	mat.renderOrder = 1

	// --- keepsakes on the deck: crystals and moon pebbles, clear of the cards -------
	const bits: BufferGeometry[] = []
	const place = (g: BufferGeometry, x: number, y: number, z: number, s: number, ex = 0, ey = 0, ez = 0) => {
		g.applyMatrix4(new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(ex, ey, ez)), new Vector3(s, s, s)))
		bits.push(g)
	}
	const shadow = (x: number, z: number, s: number) => {
		const d = new CircleGeometry(1, 20)
		d.rotateX(-Math.PI / 2)
		d.scale(1.3, 1, 0.9)
		place(tint(d, "#262454"), x + 0.05 * s, 0.006, z + 0.05 * s, 0.19 * s)
	}
	const glints: Glow[] = []
	const cluster = (x: number, z: number, s: number, base: string, pale: string, dark: string, glow: string) => {
		shadow(x, z, s)
		for (const [dx, dz, h, lean, turnY] of [[0, 0, 1, 0.06, 0.2], [-0.13, 0.07, 0.62, 0.5, 1.4], [0.14, 0.05, 0.7, -0.45, 2.3], [0.03, 0.13, 0.42, 0.15, 0.7]] as const) {
			const g = new OctahedronGeometry(0.1)
			g.scale(1, 2.5, 1)
			place(tint(g, shaded(base, pale, dark, 0.09)), x + dx * s, 0.19 * h * s, z + dz * s, h * s, 0.2, turnY, lean)
		}
		glints.push({ p: new Vector3(x, 0.3 * s, z), size: 120 * s, color: glow, seed: r() })
	}
	const pebble = (x: number, z: number, s: number) => {
		shadow(x, z, s * 0.6)
		const g = rock.clone()
		g.scale(0.14, 0.12, 0.14)
		place(g, x, 0.07 * s, z, s, 0, x * 3, 0)
	}
	const sideX = Math.min(T.rx * 0.8, (W * 0.44) / px)
	const beside = sideX > 2.5
	if (beside) {
		cluster(-sideX, 0.55, 1.15, "#8b6be0", "#e3ceff", "#46309a", "#6a45c8")
		cluster(sideX, 0.2, 0.9, "#3cb9ae", "#c6fff2", "#1f6275", "#218a86")
		pebble(-sideX + 0.38, 0.86, 1)
		pebble(sideX - 0.3, 0.55, 1.2)
		pebble(sideX + 0.02, 0.72, 0.7)
	} else {
		cluster(-sideX - 0.04, 1.66, 0.8, "#8b6be0", "#e3ceff", "#46309a", "#5c3cb0")
		cluster(sideX + 0.02, 1.7, 0.65, "#3cb9ae", "#c6fff2", "#1f6275", "#1d7a76")
		pebble(-sideX + 0.3, 1.82, 0.8)
	}
	add(merge(bits), new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }))

	// Motes of stardust, and the glow of the crystals.
	const dust: Glow[] = glints
	for (let i = 0; i < (quality === 2 ? 30 : 16); i++) {
		const y = top + r() * (f.cy + px * 0.5 - top)
		let x = r() * W
		if (y > edge && Math.abs(x - f.cx) < px * 1.9) x = f.cx + Math.sign(x - f.cx) * (px * 1.9 + r() * Math.max(10, W / 2 - px * 1.9))
		dust.push({ p: spot(x, y, f.dist * (0.75 + r() * 0.45)), size: 6 + r() * 10, color: r() < 0.5 ? "#9fe8ff" : "#ffd9a8", seed: r() })
	}
	const motes = glowPoints(dust, 0.05, dot)
	keep(motes.geometry); keep(motes.material)
	motes.renderOrder = 4
	group.add(motes)

	const points = [stars, lamps, motes]
	const update = (t: number, pixelRatio: number) => {
		sway.uniforms.uTime!.value = deckMat.uniforms.uTime!.value = t
		const scale = pixelRatio * f.dist * 1.1 * Math.min(1.3, Math.max(0.8, H / 844))
		for (let i = 0; i < points.length; i++) {
			const u = points[i]!.material.uniforms
			u.uTime!.value = t
			u.uScale!.value = scale
		}
		bigMove(0, Math.sin(t * 0.21) * 3)
		homeMove(0, Math.sin(t * 0.27 + 2) * 3)
		tinyMove(Math.sin(t * 0.13) * 6, Math.sin(t * 0.31 + 4) * 3)
		const ax = Math.sin(t * 0.23) * 5, ay = Math.sin(t * 0.6) * 4
		bodyMove(ax, ay)
		waveMove(ax, ay)
		wave.quaternion.copy(CAM).multiply(turn.setFromAxisAngle(ZAXIS, Math.sin(t * 3.2) * 0.3 * Math.max(0, Math.min(1, Math.sin(t * 0.8) * 2 + 1)) - 0.05))
		palMove(Math.sin(t * 0.35) * 6, Math.sin(t * 0.9) * 4)
		pal.quaternion.copy(CAM).multiply(turn.setFromAxisAngle(ZAXIS, Math.sin(t * 0.7) * 0.07))
		fly(t)
		drift(t)
	}
	update(3, 1)
	return { group, update, dispose: () => { for (const t of trash) t.dispose() } }
}
