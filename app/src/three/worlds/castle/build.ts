import {
	AdditiveBlending, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, ConeGeometry, DoubleSide, Euler, Group, InstancedMesh, LatheGeometry, type Material,
	Matrix4, Mesh, MeshBasicMaterial, OctahedronGeometry, PlaneGeometry, Points, Quaternion, ShaderMaterial, SphereGeometry, type Texture, TorusGeometry,
	TubeGeometry, Vector2, Vector3,
} from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"
import { DECK_X, type Framing, PILE_X, PITCH, project, type TableLayout } from "../../layout"
import type { Quality } from "../types"
import { arch, balcony, candle, canvas, castlePlan, cloth, dragon, rng, sky, softDot } from "./paint"

/*
 * Composed like a stage set: `spot(px, py, depth)` finds the point that appears at a given pixel of
 * the normal view. Scenery is painted in those same pixels and stood facing the camera, so it fits
 * any screen shape. Only the table and what lies on it are solid.
 */
const SIN = Math.sin(PITCH), COS = Math.cos(PITCH)
const CAM = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -PITCH)

const spotFor = (f: Framing) => (px: number, py: number, depth: number): Vector3 => new Vector3(
	((px - f.cx) * depth) / f.focal,
	f.dist * SIN - depth * SIN + ((f.cy - py) * depth * COS) / f.focal,
	f.dist * COS - depth * COS - ((f.cy - py) * depth * SIN) / f.focal,
)
/** Screen right and up, as world directions. */
const RIGHT = new Vector3(1, 0, 0), UP = new Vector3(0, COS, -SIN)

const TO_SCREEN = /* glsl */ `gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);`
const OUT = /* glsl */ `
	#include <colorspace_fragment>`
/** Shared bob of the floating candles and their haloes. */
const BOB = /* glsl */ `sin(uTime * 0.85 + aSeed * 6.2831853)`
const UPV = `vec3(0.0, ${COS.toFixed(5)}, ${(-SIN).toFixed(5)})`

/** Gives a geometry flat vertex colours, unindexed, so parts can be merged. */
const tint = (g: BufferGeometry, color: (x: number, y: number, z: number, nx: number, ny: number, nz: number) => Color): BufferGeometry => {
	const flat = g.index ? g.toNonIndexed() : g
	if (flat !== g) g.dispose()
	const p = flat.getAttribute("position"), n = flat.getAttribute("normal"), out = new Float32Array(p.count * 3)
	for (let i = 0; i < p.count; i++) color(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i)).toArray(out, i * 3)
	flat.setAttribute("color", new BufferAttribute(out, 3))
	flat.deleteAttribute("uv")
	flat.deleteAttribute("normal")
	return flat
}
const scratch = new Color(), other = new Color()
/** Painted light from the upper left: `lit` where the surface faces it, `dark` where it turns away. */
const shaded = (base: string, lit: string, dark: string) => (_x: number, _y: number, _z: number, nx: number, ny: number, nz: number) => {
	const l = Math.max(-1, Math.min(1, -nx * 0.7 + ny * 0.55 - nz * 0.25 - 0.1))
	return scratch.set(base).lerp(other.set(l > 0 ? lit : dark), Math.abs(l))
}
const gold = shaded("#c8924e", "#ffe6a8", "#6a3f36")
const merge = (parts: BufferGeometry[]): BufferGeometry => {
	const g = mergeGeometries(parts)
	parts.forEach(p => p.dispose())
	return g
}

/** Quads in one geometry: corners as world points with their atlas rectangle and two extra numbers. */
const quads = () => {
	const pos: number[] = [], uv: number[] = [], data: number[] = []
	return {
		/** A grid of `n` columns from left to right; u/v rectangle is in 0..1 with v upwards. */
		add(at: Vector3, w: number, h: number, rect: [number, number, number, number], a: number, b: number, n = 1) {
			const [u0, v0, u1, v1] = rect
			const v = (i: number, j: number) => {
				const p = at.clone().addScaledVector(RIGHT, (i / n - 0.5) * w).addScaledVector(UP, (j - 0.5) * h)
				pos.push(p.x, p.y, p.z)
				uv.push(u0 + (u1 - u0) * (i / n), v0 + (v1 - v0) * j)
				data.push(a, b)
			}
			for (let i = 0; i < n; i++) { v(i, 0); v(i + 1, 0); v(i + 1, 1); v(i, 0); v(i + 1, 1); v(i, 1) }
		},
		build() {
			const g = new BufferGeometry()
			g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3))
			g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2))
			g.setAttribute("aData", new BufferAttribute(new Float32Array(data), 2))
			return g
		},
	}
}

const sprite = (tex: Texture, vertex: string, uniforms: Record<string, { value: unknown }> = {}) => new ShaderMaterial({
	transparent: true, depthWrite: false, side: DoubleSide,
	uniforms: { uTime: { value: 0 }, uTex: { value: tex }, ...uniforms },
	vertexShader: /* glsl */ `attribute vec2 aData; uniform float uTime; varying vec2 vU;
	void main() { vU = uv; vec3 p = position; ${vertex} ${TO_SCREEN} }`,
	fragmentShader: /* glsl */ `uniform sampler2D uTex; varying vec2 vU;
	void main() { gl_FragColor = texture2D(uTex, vU); if (gl_FragColor.a < 0.01) discard; ${OUT} }`,
})

export type Castle = { group: Group; update: (t: number, pixelRatio: number) => void; dispose: () => void }

export const buildCastle = (layout: TableLayout, quality: Quality): Castle => {
	const f = layout.home, W = f.width, H = f.height, top = layout.insets.top
	const spot = spotFor(f), group = new Group()
	const trash: { dispose: () => void }[] = []
	const keep = <T extends { dispose: () => void }>(x: T): T => { trash.push(x); return x }
	const add = <M extends Material>(g: BufferGeometry, m: M, order = 0) => {
		const mesh = new Mesh(keep(g), keep(m))
		mesh.renderOrder = order
		group.add(mesh)
		return mesh
	}
	const T = layout.table, r = rng(5)
	const wide = W > H, short = H < 520
	const sharp = quality ? 2 : 1.25
	/** Screen y of the far and widest parts of the table. */
	const edge = project(f, 0, 0, T.cz - T.rz).y
	const widest = project(f, 0, 0, T.cz).y
	// The balustrade stands a little below the far edge, so it shows either side of the table.
	const foot = short ? H * 0.42 : edge + Math.min(H * 0.13, (widest - edge) * 0.27)
	const rail = Math.max(36, Math.min(78, H * (short ? 0.11 : 0.072)))
	const railTop = foot - rail

	/** A painted flat covering the screen rectangle x0..x1, y0..y1, drawn in screen pixels. */
	const flat = (x0: number, y0: number, x1: number, y1: number, depth: number, order: number, draw: (c: CanvasRenderingContext2D) => void, transparent = true) => {
		const w = x1 - x0, h = y1 - y0, k = Math.min(sharp, (quality ? 2048 : 1280) / Math.max(w, h))
		const tex = keep(canvas(w * k, h * k, c => { c.scale(k, k); c.translate(-x0, -y0); draw(c) }))
		const m = add(new PlaneGeometry((w * depth) / f.focal, (h * depth) / f.focal), new MeshBasicMaterial({ map: tex, transparent, depthWrite: !transparent }), order)
		m.position.copy(spot((x0 + x1) / 2, (y0 + y1) / 2, depth))
		m.quaternion.copy(CAM)
		return m
	}

	// --- sky and castle ------------------------------------------------------
	const low = railTop + rail * 0.55
	// Tower tips aim high; on tall screens they stop short of the very top, where the buttons are.
	const high = Math.max(short ? 10 : 16, low * 0.12)
	const plan = castlePlan(W, low, high, wide)
	const moon = { x: W * (wide ? 0.385 : 0.355), y: short ? 40 : Math.max(34, low * 0.24), size: Math.max(13, Math.min(40, W * 0.036, low * 0.17)) }
	const skyUp = -H * 0.16, skyDown = foot + 12, dSky = 40
	flat(-W * 0.18, skyUp, W * 1.18, skyDown, dSky, -10, c => sky(c, { left: -W * 0.18, right: W * 1.18, up: skyUp, down: skyDown, W, low, moon, plan }), false)

	// --- pennants on every tower ----------------------------------------------
	{
		const pos: number[] = [], col: number[] = [], loose: number[] = []
		const colors = ["#e0739a", "#f0b867", "#7fb6c9", "#b98ad6"].map(c => new Color(c))
		const d = 36, unit = d / f.focal, n = 7
		plan.tips.forEach((tip, i) => {
			const len = Math.max(11, tip.size * 0.95), h = len * 0.42, at = spot(tip.x, tip.y + h * 0.15, d)
			const base = colors[i % 4]!
			const v = (t: number, s: number) => {
				const p = at.clone().addScaledVector(RIGHT, t * len * unit).addScaledVector(UP, (s * (1 - t * 0.9) * h * 0.5 - t * h * 0.12) * unit)
				pos.push(p.x, p.y, p.z)
				loose.push(t, i * 1.7, h * unit * 0.3)
				scratch.copy(base).multiplyScalar(s > 0 ? 1.06 : 0.76).lerp(other.set("#d99cbe"), tip.haze).toArray(col, col.length)
			}
			for (let k = 0; k < n; k++) {
				const a = k / n, b = (k + 1) / n
				v(a, -1); v(b, -1); v(b, 1); v(a, -1); v(b, 1); v(a, 1)
			}
		})
		const g = new BufferGeometry()
		g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3))
		g.setAttribute("color", new BufferAttribute(new Float32Array(col), 3))
		g.setAttribute("aData", new BufferAttribute(new Float32Array(loose), 3))
		const m = new ShaderMaterial({
			side: DoubleSide, vertexColors: true, transparent: true, depthWrite: false, uniforms: { uTime: { value: 0 } },
			vertexShader: /* glsl */ `attribute vec3 aData; uniform float uTime; varying vec3 vC;
			void main() {
				float wave = sin(uTime * 3.2 - aData.x * 6.5 + aData.y);
				vec3 p = position + ${UPV} * (wave * aData.x * aData.z);
				vC = color * (1.0 + 0.16 * cos(uTime * 3.2 - aData.x * 6.5 + aData.y) * aData.x);
				${TO_SCREEN}
			}`,
			fragmentShader: /* glsl */ `varying vec3 vC; void main() { gl_FragColor = vec4(vC, 1.0); ${OUT} }`,
		})
		add(g, m, -9).frustumCulled = false
	}

	// --- the dragon -----------------------------------------------------------
	const dragonW = Math.max(62, Math.min(150, W * 0.11, H * 0.2))
	const dDragon = 24, dragonUnit = dDragon / f.focal
	const dragonTex = keep(canvas(512, 256, dragon))
	const dg = quads()
	{
		const w = dragonW * dragonUnit, k = w / 320, origin = new Vector3()
		const wing = (x: number, y: number, s: number, shade: number) => {
			// Root of the wing sits at (x, y) in the body picture.
			const ww = 192 * s * k, wh = 256 * s * k
			const root = origin.clone().addScaledVector(RIGHT, (x - 160) * k).addScaledVector(UP, (128 - y) * k)
			const centre = root.clone().addScaledVector(RIGHT, (16 / 192 - 0.5) * ww).addScaledVector(UP, (214 / 256 - 0.5) * wh)
			// Mirrored, so the wing sweeps back towards the tail.
			dg.add(centre, ww, wh, [1, 0, 320 / 512, 1], shade, root.dot(UP))
		}
		wing(196, 124, 0.72, 2)
		dg.add(origin, w, 256 * k, [0, 0, 320 / 512, 1], 0, 0, 16)
		wing(170, 144, 0.86, 1)
	}
	const dragonMat = new ShaderMaterial({
		transparent: true, depthWrite: false, side: DoubleSide,
		uniforms: { uTime: { value: 0 }, uTex: { value: dragonTex }, uW: { value: dragonW * dragonUnit } },
		vertexShader: /* glsl */ `attribute vec2 aData; uniform float uTime, uW; varying vec2 vU; varying float vShade;
		void main() {
			vU = uv; vec3 p = position; vec3 up = ${UPV};
			vShade = aData.x > 1.5 ? 0.72 : 1.0;
			if (aData.x > 0.5) {
				float h = dot(p, up) - aData.y;
				p += up * h * (0.68 + 0.34 * sin(uTime * 6.0 - aData.x * 0.5) - 1.0);
			} else {
				float tail = clamp(0.45 - uv.x * 1.6, 0.0, 1.0);
				p += up * sin(uTime * 3.0 + uv.x * 14.0) * tail * uW * 0.07;
			}
			${TO_SCREEN}
		}`,
		fragmentShader: /* glsl */ `uniform sampler2D uTex; varying vec2 vU; varying float vShade;
		void main() { vec4 t = texture2D(uTex, vU); if (t.a < 0.01) discard;
			gl_FragColor = vec4(mix(t.rgb, vec3(0.55, 0.33, 0.55), 0.1) * vShade, t.a); ${OUT} }`,
	})
	const flyer = add(dg.build(), dragonMat, -8)
	flyer.frustumCulled = false
	flyer.quaternion.identity()
	const dragonY = short ? Math.max(48, railTop * 0.45) : Math.max(top + dragonW * 0.25, railTop * 0.45)
	const from = spot(-dragonW, dragonY, dDragon), to = spot(W + dragonW, dragonY - Math.min(20, H * 0.02), dDragon)
	/** One crossing every PERIOD seconds, FLIGHT of them in view, turning round each time. */
	const PERIOD = 24, FLIGHT = 13
	const fly = (t: number) => {
		const lap = Math.floor(t / PERIOD), u = (t - lap * PERIOD) / FLIGHT
		flyer.visible = u < 1
		if (u >= 1) return
		const back = lap % 2 === 1
		flyer.position.lerpVectors(back ? to : from, back ? from : to, u).addScaledVector(UP, Math.sin(u * 14) * dragonW * 0.12 * dragonUnit)
		// Facing is mirrored about the dragon's own middle, which is at the local origin.
		flyer.scale.x = back ? -1 : 1
	}

	// --- terrace, balustrade and arches ----------------------------------------
	const tableW = (T.rx * f.focal) / (f.dist + 0.3)
	flat(-W * 0.2, railTop - rail * 0.7, W * 1.2, H * 1.22, 13, -7, c => balcony(c, {
		left: -W * 0.2, right: W * 1.2, down: H * 1.22, W, cx: f.cx, top: railTop, foot,
		shadow: { x: f.cx + rail * 0.4, y: widest + rail, rx: tableW * 1.35, ry: (widest - edge) * 1.5 },
	}))
	const col = wide ? Math.max(34, Math.min(76, W * 0.048)) : Math.max(20, Math.min(46, W * 0.058))
	const reach = wide ? Math.min(W * 0.21, 320) : W * 0.27
	const spring = Math.max(short ? 62 : top + 24, railTop * 0.62)
	const pad = W * 0.16, up = skyUp, base = foot + rail * 0.16
	{
		const x0 = -pad, x1 = reach + 4, k = Math.min(sharp, 1400 / Math.max(x1 - x0, base - up))
		const tex = keep(canvas((x1 - x0) * k, (base - up) * k, c => { c.scale(k, k); c.translate(-x0, -up); arch(c, { pad, up, col, reach, spring, foot: base }) }))
		const d = 12, unit = d / f.focal, q = quads()
		// The right arch is the same picture mirrored.
		q.add(spot((x0 + x1) / 2, (up + base) / 2, d), (x1 - x0) * unit, (base - up) * unit, [0, 0, 1, 1], 0, 0)
		q.add(spot(W - (x0 + x1) / 2, (up + base) / 2, d), (x1 - x0) * unit, (base - up) * unit, [1, 0, 0, 1], 0, 0)
		add(q.build(), sprite(tex, ""), -6)
	}

	// --- floating candles -------------------------------------------------------
	const dCandle = 11, cu = dCandle / f.focal
	const candleH = Math.max(32, Math.min(70, H * 0.068, W * 0.11))
	// x as a share of the width, y as a share of the sky above the rail, then size.
	const places: [number, number, number][] = wide
		? [[0.075, 0.66, 1], [0.135, 0.9, 0.72], [0.315, 0.55, 0.8], [0.645, 0.5, 0.7], [0.875, 0.8, 0.9], [0.93, 0.54, 0.68]]
		: [[0.11, 0.72, 0.92], [0.3, 0.52, 0.66], [0.71, 0.6, 0.72], [0.9, 0.78, 0.86]]
	const candleTex = keep(canvas(128, 192, candle))
	const cq = quads(), halos: { p: Vector3; size: number; color: string; seed: number; bob: number }[] = []
	places.forEach(([x, y, s], i) => {
		const h = candleH * s, seed = (i * 0.618) % 1
		const py = Math.max(short ? 70 : top + h * 0.4, railTop * y), at = spot(W * x, py, dCandle)
		cq.add(at, h * 0.34 * cu, h * cu, [0, 0, 0.5, 1], 0, seed)
		const flameAt = at.clone().addScaledVector(UP, h * 0.53 * cu)
		cq.add(flameAt, h * 0.24 * cu, h * 0.36 * cu, [0.5, 0.45, 1, 1], 1, seed)
		halos.push({ p: flameAt, size: h * 1.5, color: "#ff9a5c", seed, bob: 1 })
	})
	const bobAmp = candleH * 0.09 * cu
	const candleMat = sprite(candleTex, /* glsl */ `
		float aSeed = aData.y;
		p += ${UPV} * ${BOB} * uBob;
		if (aData.x > 0.5) p.x += sin(uTime * 7.0 + aSeed * 40.0 + uv.y * 3.0) * uBob * 0.22 * (uv.y - 0.45);`, { uBob: { value: bobAmp } })
	candleMat.vertexShader = "uniform float uBob;\n" + candleMat.vertexShader
	add(cq.build(), candleMat, 2).frustumCulled = false

	// --- glows: haloes, lit windows, stars and drifting sparkles ----------------
	const dot = keep(canvas(64, 64, softDot))
	const points = [...halos]
	plan.windows.forEach((w, i) => points.push({ p: spot(w.x, w.y, 35), size: w.size * 6, color: "#a8602c", seed: (i * 0.29) % 1, bob: 0 }))
	const stars = quality ? 26 : 12
	for (let i = 0; i < stars; i++) points.push({ p: spot(r() * W, r() ** 1.5 * railTop * 0.55, 34), size: 6 + r() * 9, color: "#fff2e0", seed: r(), bob: 0 })
	const still = points.length
	const sparks = quality === 2 ? 30 : quality === 1 ? 18 : 8
	const tableHalf = (T.rx * f.focal) / f.dist
	for (let i = 0; i < sparks; i++) {
		// In the air around the scene, never over the cards.
		const y = top * 0.5 + r() * (f.cy - top * 0.5)
		let x = r() * W
		if (y > edge && Math.abs(x - f.cx) < tableHalf * 0.8) x = f.cx + Math.sign(x - f.cx || 1) * (tableHalf * 0.8 + r() * Math.max(8, W / 2 - tableHalf * 0.8))
		points.push({ p: spot(x, y, 9 + r() * 2), size: 6 + r() * 9, color: r() < 0.5 ? "#ffd9a0" : "#ffc4e4", seed: r(), bob: 0 })
	}
	let glows: ShaderMaterial
	{
		const n = points.length, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), dat = new Float32Array(n * 4)
		points.forEach(({ p, size, color, seed, bob }, i) => {
			p.toArray(pos, i * 3)
			scratch.set(color).toArray(col, i * 3)
			// Sizes are in screen pixels at the point's own depth.
			const depth = f.dist - p.y * SIN - p.z * COS
			dat.set([size * depth, seed, bob, i >= still ? 1 : 0], i * 4)
		})
		const g = new BufferGeometry()
		g.setAttribute("position", new BufferAttribute(pos, 3))
		g.setAttribute("color", new BufferAttribute(col, 3))
		g.setAttribute("aData", new BufferAttribute(dat, 4))
		glows = new ShaderMaterial({
			transparent: true, depthWrite: false, blending: AdditiveBlending, vertexColors: true,
			uniforms: { uTime: { value: 0 }, uTex: { value: dot }, uScale: { value: 1 }, uBob: { value: bobAmp } },
			vertexShader: /* glsl */ `
			attribute vec4 aData; uniform float uTime, uScale, uBob; varying vec4 vC;
			void main() {
				float aSeed = aData.y, s = aSeed * 6.2831853;
				vec3 p = position + ${UPV} * ${BOB} * uBob * aData.z;
				p += aData.w * 0.26 * vec3(sin(uTime * 0.23 + s * 3.0), sin(uTime * 0.31 + s * 5.0) * 0.7, cos(uTime * 0.19 + s * 7.0));
				float tw = 0.66 + 0.34 * sin(uTime * (0.7 + aSeed) + s * 9.0);
				vC = vec4(color, mix(tw, 0.8 + 0.08 * sin(uTime * 6.0 + s * 4.0), aData.z));
				vec4 mv = modelViewMatrix * vec4(p, 1.0);
				gl_Position = projectionMatrix * mv;
				gl_PointSize = aData.x * uScale / -mv.z;
			}`,
			fragmentShader: /* glsl */ `uniform sampler2D uTex; varying vec4 vC;
			void main() { gl_FragColor = vec4(vC.rgb, texture2D(uTex, gl_PointCoord).a * vC.a); ${OUT} }`,
		})
		const m = new Points(keep(g), keep(glows))
		m.frustumCulled = false
		m.renderOrder = 3
		group.add(m)
	}

	// --- table ------------------------------------------------------------------
	const seg = 96
	const rim = (a: number, k: number): [number, number] => [Math.cos(a) * T.rx * k, T.cz + Math.sin(a) * T.rz * k]
	{
		const pos: number[] = [0, 0, T.cz], uv: number[] = [0.5, 0.5], idx: number[] = []
		for (const k of [0.55, 1]) for (let i = 0; i < seg; i++) {
			const [x, z] = rim((i / seg) * Math.PI * 2, k)
			pos.push(x, 0, z)
			uv.push(x / (2 * T.rx) + 0.5, 0.5 - (z - T.cz) / (2 * T.rz))
		}
		for (let i = 0; i < seg; i++) {
			const j = (i + 1) % seg, a = 1 + i, b = 1 + j
			idx.push(0, b, a, a, b, a + seg, b, b + seg, a + seg)
		}
		const g = new BufferGeometry()
		g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3))
		g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2))
		g.setIndex(idx)
		const size = quality ? 1536 : 1024
		const map = keep(canvas(size, size * T.rz / T.rx, (c, w, h) => cloth(c, w, h, { rx: T.rx, rz: T.rz, cz: T.cz, matX: (PILE_X + DECK_X) / 2 })))
		map.anisotropy = 8
		add(g, new ShaderMaterial({
			side: DoubleSide,
			uniforms: { uMap: { value: map }, uSize: { value: new Vector3(T.rx, T.rz, T.cz) } },
			vertexShader: /* glsl */ `varying vec2 vU; varying vec3 vP; void main() { vU = uv; vP = position; vec3 p = position; ${TO_SCREEN} }`,
			fragmentShader: /* glsl */ `uniform sampler2D uMap; uniform vec3 uSize; varying vec2 vU; varying vec3 vP;
			void main() {
				vec3 c = texture2D(uMap, vU).rgb;
				vec2 n = vec2(vP.x / uSize.x, (vP.z - uSize.z) / uSize.y);
				// Moonlight and candlelight pool at the far left; the near side falls into shade behind your hand.
				vec2 d = n - vec2(-0.3, -0.55);
				c *= mix(vec3(0.66, 0.58, 0.72), vec3(1.2, 1.07, 1.05), exp(-dot(d, d) * 1.2));
				c += vec3(1.0, 0.62, 0.5) * smoothstep(0.93, 1.0, length(n)) * smoothstep(0.3, -0.8, n.y) * 0.1;
				gl_FragColor = vec4(c, 1.0); ${OUT}
			}`,
		}))
	}
	{
		// Gold rim, pleated skirt and fringe, as one mesh.
		const parts: BufferGeometry[] = []
		const circle = (k: number, y: number) => new CatmullRomCurve3(Array.from({ length: 48 }, (_, i) => { const [x, z] = rim((i / 48) * Math.PI * 2, k); return new Vector3(x, y, z) }), true)
		parts.push(tint(new TubeGeometry(circle(1.004, -0.035), 160, 0.052, 8, true), gold))
		const drop = 1.05, folds = 30, n = folds * 8
		const sv: number[] = [], sc: number[] = []
		const light = new Color("#8a3a6c"), dim = new Color("#391844"), trim = new Color("#d9a35c")
		const ringAt = (i: number, row: number): [number, number, number, Color] => {
			const a = (i / n) * Math.PI * 2, wave = Math.sin(a * folds)
			const k = 1.004 + row * (0.035 + 0.022 * wave)
			const [x, z] = rim(a, k)
			const y = -0.06 - row * (drop - 0.16 * Math.abs(Math.sin(a * folds / 2)))
			const c = dim.clone().lerp(light, 0.5 + 0.5 * Math.sin(a * folds + 0.9)).multiplyScalar(1 - row * 0.25)
			return [x, y, z, c]
		}
		const push = (p: [number, number, number, Color]) => { sv.push(p[0], p[1], p[2]); p[3].toArray(sc, sc.length) }
		for (let i = 0; i < n; i++) for (const [r0, r1, golden] of [[0, 0.78, false], [0.78, 0.86, true], [0.86, 1, false]] as const) {
			const q = [ringAt(i, r0), ringAt(i + 1, r0), ringAt(i + 1, r1), ringAt(i, r1)]
			if (golden) for (const p of q) p[3] = trim.clone().multiplyScalar(0.65 + 0.35 * p[3].r * 2)
			push(q[0]!); push(q[2]!); push(q[1]!); push(q[0]!); push(q[3]!); push(q[2]!)
		}
		const skirt = new BufferGeometry()
		skirt.setAttribute("position", new BufferAttribute(new Float32Array(sv), 3))
		skirt.setAttribute("color", new BufferAttribute(new Float32Array(sc), 3))
		parts.push(skirt)
		add(merge(parts), new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }))
	}

	// --- royal treasures on the table -------------------------------------------
	{
		const bits: BufferGeometry[] = []
		const place = (parts: BufferGeometry[], x: number, z: number, s: number, yaw = 0) => {
			const m = new Matrix4().compose(new Vector3(x, 0, z), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw), new Vector3(s, s, s))
			for (const g of parts) { g.applyMatrix4(m); bits.push(g) }
		}
		const gem = (x: number, y: number, z: number, s: number, color: string) => {
			const g = new OctahedronGeometry(s)
			g.scale(1, 0.8, 1)
			g.translate(x, y, z)
			return tint(g, shaded(color, "#ffffff", "#4a2458"))
		}
		const lathe = (profile: [number, number][]) => new LatheGeometry(profile.map(([x, y]) => new Vector2(x, y)), 20)
		const crown = () => {
			const parts = [tint(lathe([[0.25, 0.02], [0.27, 0.05], [0.25, 0.17], [0.235, 0.17]]), gold)]
			const inside = lathe([[0.232, 0.17], [0.22, 0.02], [0, 0.015]])
			parts.push(tint(inside, shaded("#8d3560", "#b4527c", "#4a1c44")))
			for (let i = 0; i < 6; i++) {
				const a = (i / 6) * Math.PI * 2, x = Math.cos(a) * 0.245, z = Math.sin(a) * 0.245
				const spike = new ConeGeometry(0.06, 0.18, 8)
				spike.translate(x, 0.25, z)
				parts.push(tint(spike, gold))
				const ball = new SphereGeometry(0.033, 8, 6)
				ball.translate(x, 0.355, z)
				parts.push(tint(ball, shaded("#ffd98c", "#fff6d4", "#9a6a3c")))
				parts.push(gem(Math.cos(a + 0.52) * 0.265, 0.095, Math.sin(a + 0.52) * 0.265, 0.045, i % 2 ? "#5fb8cf" : "#e05c88"))
			}
			const foot = new TorusGeometry(0.255, 0.022, 6, 28)
			foot.rotateX(Math.PI / 2)
			foot.translate(0, 0.035, 0)
			parts.push(tint(foot, gold))
			return parts
		}
		const goblet = () => [
			tint(lathe([[0, 0], [0.17, 0.005], [0.15, 0.045], [0.04, 0.09], [0.035, 0.22], [0.075, 0.25], [0.04, 0.28], [0.12, 0.32], [0.18, 0.42], [0.19, 0.56], [0.175, 0.57]]), gold),
			tint(lathe([[0.176, 0.565], [0.15, 0.53], [0, 0.53]]), shaded("#7e2f68", "#c25c92", "#3f1440")),
			gem(0, 0.43, 0.19, 0.045, "#e05c88"),
		]
		const half = (W * 0.44 * f.dist) / f.focal
		const sideX = Math.min(T.rx * 0.76, half)
		const beside = sideX > 2.45
		if (beside) {
			place(crown(), -sideX, 0.75, 1.15, 0.3)
			place(goblet(), sideX, 0.35, 1.05)
		}
		const gx = beside ? sideX : Math.min(1.45, half)
		const gz = beside ? 1.15 : 1.75
		for (const [dx, dz, s, c] of [[-0.02, 0, 0.085, "#e8749c"], [0.2, 0.14, 0.062, "#6fc2d6"], [-0.18, 0.2, 0.052, "#c79be8"]] as const) {
			bits.push(gem(-gx + dx + (beside ? 0.36 : 0), s * 0.6, gz + dz, s, c))
			bits.push(gem(gx - dx, s * 0.6, gz - 0.2 + dz, s * 0.85, c))
		}
		add(merge(bits), new MeshBasicMaterial({ vertexColors: true }))
	}

	// --- rose petals: a few resting on the cloth, some drifting down -------------
	const petal = new BufferGeometry()
	petal.setAttribute("position", new BufferAttribute(new Float32Array([-0.5, 0, 0, -0.1, 0.06, -0.38, 0.45, 0.1, -0.26, 0.36, 0.05, 0, 0.45, 0.1, 0.26, -0.1, 0.06, 0.38]), 3))
	petal.setAttribute("color", new BufferAttribute(new Float32Array([0.62, 0.5, 0.56, 0.9, 0.86, 0.88, 1, 1, 1, 0.86, 0.8, 0.84, 1, 0.97, 0.98, 0.84, 0.76, 0.8]), 3))
	petal.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5])
	const resting = wide ? 12 : 7, falling = quality === 2 ? 9 : quality === 1 ? 5 : 0
	const petals = keep(new InstancedMesh(keep(petal), keep(new MeshBasicMaterial({ vertexColors: true, side: DoubleSide })), resting + falling))
	petals.frustumCulled = false
	const tones = ["#e58aa9", "#d46a93", "#f2b2c2", "#c95f86"].map(c => new Color(c))
	const m4 = new Matrix4(), eu = new Euler(), qu = new Quaternion(), sc = new Vector3(), at = new Vector3()
	for (let i = 0; i < resting; i++) {
		// Outside the rug where the cards are.
		const [x, z] = rim(r() * Math.PI * 2, 0.72 + r() * 0.2)
		petals.setMatrixAt(i, m4.compose(at.set(x, 0.008, z), qu.setFromEuler(eu.set(0, r() * 6, 0)), sc.setScalar(0.13 + r() * 0.08)))
	}
	for (let i = 0; i < resting + falling; i++) petals.setColorAt(i, tones[i % 4]!)
	group.add(petals)
	// Petals fall down the two sides of the screen only.
	const drops = Array.from({ length: falling }, (_, i) => ({
		x: (i % 2 ? 1 - r() * 0.2 : r() * 0.2) * W, d: 8 + r() * 3, off: r(), v: 0.03 + r() * 0.025, s: 9 + r() * 7,
	}))
	const reachY = Math.max(edge, foot) + 60
	const origin = spot(0, 0, 1), dx = spot(1, 0, 1).sub(origin), dy = spot(0, 1, 1).sub(origin)
	const camAt = new Vector3(0, f.dist * SIN, f.dist * COS)
	const step = origin.clone().sub(camAt)
	const fall = (t: number) => {
		for (let i = 0; i < drops.length; i++) {
			const l = drops[i]!, u = (l.off + t * l.v) % 1
			const px = l.x + Math.sin(t * 0.8 + i * 2) * 20, py = u * reachY
			// spot(px, py, l.d) without allocating.
			at.copy(step).addScaledVector(dx, px).addScaledVector(dy, py).multiplyScalar(l.d).add(camAt)
			const s = ((l.s * l.d) / f.focal) * Math.min(1, u * 8, (1 - u) * 6)
			petals.setMatrixAt(resting + i, m4.compose(at, qu.setFromEuler(eu.set(t * 1.1 + i, t * 0.6 + i * 2, Math.sin(t + i) * 0.9)), sc.setScalar(s)))
		}
		if (falling) petals.instanceMatrix.needsUpdate = true
	}

	const timed = group.children.map(o => (o as Mesh).material as ShaderMaterial).filter(m => m.uniforms?.uTime)
	const update = (t: number, pixelRatio: number) => {
		for (const m of timed) m.uniforms.uTime!.value = t
		glows.uniforms.uScale!.value = pixelRatio
		fly(t)
		fall(t)
	}
	update(0, 1)
	return { group, update, dispose: () => { for (const t of trash) t.dispose() } }
}
