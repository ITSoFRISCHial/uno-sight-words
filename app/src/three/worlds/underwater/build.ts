import {
	AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Group, InstancedBufferAttribute, InstancedMesh, type Material,
	Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Points, Quaternion, ShaderMaterial, type Texture, Vector3,
} from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"
import { DECK_X, type Framing, PILE_X, PITCH, project, type TableLayout } from "../../layout"
import type { Quality } from "../types"
import { brain, branch, chest, pearl, place, rock, scallop, starfish, tubeCoral } from "./models"
import { beams, bubble, caustic, farSea, fishSheet, nearReef, paint, rng, sand, seaFan, shell, softDot, turtleSheet } from "./paint"

/*
 * Composed like a stage set: `spot(px, py, depth)` finds the point that appears at a given pixel of
 * the normal view, so reef towers, kelp and creatures frame the table at any screen shape.
 */
const SIN = Math.sin(PITCH), COS = Math.cos(PITCH)
/** Standing scenery leans back so that its "up" is the screen's up. */
const RAKE = (-36 * Math.PI) / 180
const CAM = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -PITCH)
const ROOM = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), RAKE)
const UNROOM = ROOM.clone().invert()

const spotInto = (f: Framing, px: number, py: number, depth: number, out: Vector3): Vector3 => out.set(
	((px - f.cx) * depth) / f.focal,
	f.dist * SIN - depth * SIN + ((f.cy - py) * depth * COS) / f.focal,
	f.dist * COS - depth * COS - ((f.cy - py) * depth * SIN) / f.focal,
)

const VERT_OUT = /* glsl */ `gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);`
const FRAG_END = "\n#include <colorspace_fragment>\n"

/** Vertex colours with a slow net of light over them. */
const reefMaterial = (net: Texture, time: { value: number }) => new ShaderMaterial({
	vertexColors: true, side: DoubleSide, uniforms: { uNet: { value: net }, uTime: time },
	vertexShader: /* glsl */ `varying vec3 vC, vP; void main() { vC = color; vec3 p = position; vP = p; ${VERT_OUT} }`,
	fragmentShader: /* glsl */ `uniform sampler2D uNet; uniform float uTime; varying vec3 vC, vP;
	void main() {
		vec2 q = vec2(vP.x + vP.y * 0.3, vP.z - vP.y * 0.6) * 0.33;
		float n = min(texture2D(uNet, q + uTime * vec2(0.012, 0.008)).r, texture2D(uNet, q * 1.3 + 0.37 - uTime * vec2(0.01, 0.014)).r);
		gl_FragColor = vec4(vC * (1.0 + n * 0.55), 1.0);
		${FRAG_END}
	}`,
})

/** Kelp and anemones: aSway is (how far this vertex may move, phase). */
const swayMaterial = (time: { value: number }) => new ShaderMaterial({
	side: DoubleSide, vertexColors: true, uniforms: { uTime: time },
	vertexShader: /* glsl */ `
	attribute vec2 aSway; uniform float uTime; varying vec3 vC;
	void main() {
		vC = color; vec3 p = position;
		p.x += (sin(uTime * 0.8 + aSway.y + p.y * 0.9) + 0.35 * sin(uTime * 1.7 + aSway.y * 2.0 + p.y * 2.3)) * aSway.x;
		p.z += cos(uTime * 0.6 + aSway.y + p.y) * aSway.x * 0.5;
		${VERT_OUT}
	}`,
	fragmentShader: /* glsl */ `varying vec3 vC; void main() { gl_FragColor = vec4(vC, 1.0); ${FRAG_END} }`,
})

class Weeds {
	pos: number[] = []
	col: number[] = []
	sway: number[] = []
	private v(p: Vector3, c: Color, amp: number, phase: number) {
		this.pos.push(p.x, p.y, p.z)
		this.col.push(c.r, c.g, c.b)
		this.sway.push(amp, phase)
	}
	private tri(a: Vector3, b: Vector3, d: Vector3, ca: Color, cb: Color, cd: Color, wa: number, wb: number, wd: number, ph: number) {
		this.v(a, ca, wa, ph)
		this.v(b, cb, wb, ph)
		this.v(d, cd, wd, ph)
	}
	/** A ribbon from `root` rising `height`, with leaves either side when `leaf` is positive. */
	strand(root: Vector3, height: number, width: number, leaf: number, low: string, high: string, amp: number, phase: number, lean = 0, steps = 18) {
		const bottom = new Color(low), top = new Color(high), a = new Color(), b = new Color(), mid = new Color()
		const at = (t: number, side: number, out: Vector3) => out.set(
			root.x + Math.sin(t * 5 + phase) * width * 1.1 + lean * t * t + side * width * 0.5 * (1 - t * 0.75),
			root.y + t * height, root.z)
		const p = new Vector3(), q = new Vector3(), s = new Vector3(), u = new Vector3()
		for (let i = 0; i < steps; i++) {
			const t = i / steps, n = (i + 1) / steps, wa = amp * t ** 1.4, wb = amp * n ** 1.4
			a.copy(bottom).lerp(top, t)
			b.copy(bottom).lerp(top, n)
			at(t, -1, p)
			at(t, 1, q)
			at(n, -1, s)
			at(n, 1, u)
			this.tri(p, q, s, a, a, b, wa, wa, wb, phase)
			this.tri(q, u, s, a, b, b, wa, wb, wb, phase)
			if (leaf > 0 && i > 1 && i % 2 === 0) {
				const side = i % 4 === 0 ? 1 : -1, len = leaf * (1.1 - t * 0.45)
				const base = at(t, side, new Vector3())
				const tip = base.clone().add(new Vector3(side * len * 0.75, len * 0.85, 0))
				const upper = base.clone().add(new Vector3(side * len * 0.12, len * 0.62, 0.03))
				const lower = base.clone().add(new Vector3(side * len * 0.62, len * 0.24, -0.03))
				mid.copy(a).lerp(top, 0.55)
				this.tri(base, upper, tip, a, mid, mid, wa, wb * 1.1, wb * 1.35, phase)
				this.tri(base, tip, lower, a, mid, a, wa, wb * 1.35, wb * 1.1, phase)
			}
		}
	}
	geometry(): BufferGeometry {
		const g = new BufferGeometry()
		g.setAttribute("position", new BufferAttribute(new Float32Array(this.pos), 3))
		g.setAttribute("color", new BufferAttribute(new Float32Array(this.col), 3))
		g.setAttribute("aSway", new BufferAttribute(new Float32Array(this.sway), 2))
		return g
	}
}

type Speck = { p: Vector3; size: number; color: string; seed: number; rise: number }

/** Soft dots: still motes drift, bubbles (rise > 0) climb `rise` units along `up` and start again. */
const specks = (list: Speck[], tex: Texture, up: Vector3, time: { value: number }, additive: boolean) => {
	const g = new BufferGeometry(), n = list.length
	const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), dat = new Float32Array(n * 3)
	list.forEach(({ p, size, color, seed, rise }, i) => { p.toArray(pos, i * 3); new Color(color).toArray(col, i * 3); dat.set([size, seed, rise], i * 3) })
	g.setAttribute("position", new BufferAttribute(pos, 3))
	g.setAttribute("color", new BufferAttribute(col, 3))
	g.setAttribute("aData", new BufferAttribute(dat, 3))
	const material = new ShaderMaterial({
		transparent: true, depthWrite: false, vertexColors: true, ...(additive ? { blending: AdditiveBlending } : {}),
		uniforms: { uTime: time, uTex: { value: tex }, uScale: { value: 1 }, uUp: { value: up } },
		vertexShader: /* glsl */ `
		attribute vec3 aData; uniform float uTime, uScale; uniform vec3 uUp; varying vec4 vC;
		void main() {
			vec3 p = position; float s = aData.y * 6.2831853, a = 1.0;
			if (aData.z > 0.0) {
				float u = fract(aData.y + uTime * (0.22 + aData.y * 0.16) / aData.z);
				p += uUp * u * aData.z;
				p.x += sin(uTime * 1.4 + s * 3.0 + u * 9.0) * 0.07;
				a = smoothstep(0.0, 0.1, u) * (1.0 - smoothstep(0.75, 1.0, u));
			} else {
				p += 0.2 * vec3(sin(uTime * 0.23 + s * 3.0), sin(uTime * 0.31 + s * 5.0) * 0.7, cos(uTime * 0.19 + s * 7.0));
				a = 0.55 + 0.35 * sin(uTime * (0.7 + aData.y) + s * 9.0);
			}
			vC = vec4(color, a);
			vec4 mv = modelViewMatrix * vec4(p, 1.0);
			gl_Position = projectionMatrix * mv;
			gl_PointSize = aData.x * uScale / -mv.z;
		}`,
		fragmentShader: /* glsl */ `uniform sampler2D uTex; varying vec4 vC;
		void main() { vec4 t = texture2D(uTex, gl_PointCoord); gl_FragColor = vec4(t.rgb * vC.rgb, t.a * vC.a); ${FRAG_END} }`,
	})
	const points = new Points(g, material)
	points.frustumCulled = false
	return points
}

/** Head, shell and four flippers in one mesh; flippers turn about their roots. */
const turtleGeometry = (): BufferGeometry => {
	const pos: number[] = [], uv: number[] = [], pivot: number[] = [], flap: number[] = []
	const quad = (corners: [number, number][], u0: number, u1: number, root: [number, number], amp: number, phase: number) => {
		const uvs: [number, number][] = [[u0, 0], [u1, 0], [u1, 1], [u0, 1]]
		for (const i of [0, 1, 2, 0, 2, 3]) {
			pos.push(corners[i]![0], corners[i]![1], 0)
			uv.push(...uvs[i]!)
			pivot.push(...root)
			flap.push(amp, phase)
		}
	}
	/** A flipper of length `len` from `root`, pointing along `angle`; `flip` mirrors it. */
	const limb = (root: [number, number], len: number, angle: number, flip: number, amp: number, phase: number) => {
		const c = Math.cos(angle), s = Math.sin(angle), w = len * 2.1
		const at = (x: number, y: number): [number, number] => [root[0] + x * c - y * flip * s, root[1] + x * s + y * flip * c]
		quad([at(-len * 0.04, -w / 2), at(len * 1.04, -w / 2), at(len * 1.04, w / 2), at(-len * 0.04, w / 2)], 0.5, 1, root, amp, phase)
	}
	limb([0.3, -0.05], 0.85, 2.1, -1, 0.35, 1.2)
	limb([-0.55, -0.2], 0.5, 3.6, 1, 0.18, 2)
	quad([[-1, -1], [1, -1], [1, 1], [-1, 1]], 0, 0.5, [0, 0], 0, 0)
	limb([0.28, -0.26], 1.05, -2.1, 1, 0.42, 0)
	const g = new BufferGeometry()
	g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3))
	g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2))
	g.setAttribute("aPivot", new BufferAttribute(new Float32Array(pivot), 2))
	g.setAttribute("aFlap", new BufferAttribute(new Float32Array(flap), 2))
	return g
}

export type Reef = { group: Group; update: (t: number, pixelRatio: number) => void; dispose: () => void }

export const buildReef = (layout: TableLayout, quality: Quality): Reef => {
	const f = layout.home, W = f.width, H = f.height, top = layout.insets.top, T = layout.table
	const group = new Group(), room = new Group()
	room.quaternion.copy(ROOM)
	group.add(room)
	const trash: { dispose: () => void }[] = []
	const keep = <X extends { dispose: () => void }>(x: X): X => { trash.push(x); return x }
	const add = (g: BufferGeometry, m: Material, parent: Group = group) => {
		keep(g)
		keep(m)
		const mesh = new Mesh(g, m)
		parent.add(mesh)
		return mesh
	}
	const spot = (px: number, py: number, depth: number) => spotInto(f, px, py, depth, new Vector3())
	/** The same pixel, in the leaning scenery's coordinates. */
	const stand = (px: number, py: number, depth: number) => spot(px, py, depth).applyQuaternion(UNROOM)
	/** World size of `pixels` seen at `depth`. */
	const units = (pixels: number, depth: number) => (pixels * depth) / f.focal
	const flat = (map: Texture, w: number, h: number, at: Vector3) => {
		const m = add(new PlaneGeometry(w, h), new MeshBasicMaterial({ map, transparent: true, depthWrite: false }))
		m.position.copy(at)
		m.quaternion.copy(CAM)
		return m
	}
	const wide = W > H, r = rng(11), px = f.focal / f.dist
	/** Screen y of the far table edge: everything above it is the view. */
	const edge = project(f, 0, 0, T.cz - T.rz).y
	const view = Math.max(90, edge - top)
	/** A size that suits the screen: reef pieces are measured in these. */
	const U = wide ? Math.min(W * 0.115, H * 0.2) : W * 0.19
	const time = { value: 0 }
	const net = keep(paint(quality ? 256 : 128, quality ? 256 : 128, caustic, true))
	const dot = keep(paint(64, 64, softDot))

	// --- open water and distant reef ---------------------------------------
	const sunX = 0.34
	const farH = H * 1.02, farW = Math.max(W * 1.06, farH * 1.25), dFar = 40
	const texW = quality ? 2048 : 1024
	const far = keep(paint(texW, Math.round((texW * farH) / farW), (c, w, h) => farSea(c, w, h, 0.5 + ((sunX - 0.5) * W) / farW)))
	const horizon = Math.max(top + 30, edge * 0.5)
	flat(far, units(farW, dFar), units(farH, dFar), spot(W / 2, horizon + farH * 0.24, dFar)).renderOrder = -10
	const nearW = Math.max(W * 1.1, 760), nearH = Math.max(H * 0.56, 300), dNear = 22
	const near = flat(keep(paint(texW, Math.round((texW * nearH) / nearW), nearReef)), units(nearW, dNear), units(nearH, dNear), spot(W / 2, edge * 0.8 + nearH * 0.24, dNear))
	near.renderOrder = -9
	const nearHome = near.position.clone()

	// --- sea bed ------------------------------------------------------------
	const sandTex = keep(paint(1024, 1024, sand, true))
	sandTex.anisotropy = 8
	const floorY = -2.6
	const floor = add(new PlaneGeometry(26, 15), new ShaderMaterial({
		uniforms: { uMap: { value: sandTex }, uNet: { value: net }, uTime: time },
		vertexShader: /* glsl */ `varying vec2 vU; void main() { vU = uv; vec3 p = position; ${VERT_OUT} }`,
		fragmentShader: /* glsl */ `uniform sampler2D uMap, uNet; uniform float uTime; varying vec2 vU;
		void main() {
			vec2 q = vU * vec2(7.0, 4.0);
			vec3 c = texture2D(uMap, q * 0.7).rgb * vec3(0.34, 0.52, 0.66);
			float n = min(texture2D(uNet, q * 0.6 + uTime * vec2(0.012, 0.008)).r, texture2D(uNet, q * 0.8 + 0.37 - uTime * vec2(0.01, 0.014)).r);
			c += vec3(0.25, 0.55, 0.5) * n * 0.5;
			c = mix(c, vec3(0.07, 0.3, 0.42), smoothstep(0.55, 1.0, vU.y));
			gl_FragColor = vec4(c, 1.0);
			${FRAG_END}
		}`,
	}), room)
	floor.rotation.x = -Math.PI / 2
	floor.position.set(0, floorY, 1.3)

	// --- reef towers, boulders and treasure ----------------------------------
	const solid: BufferGeometry[] = [], weeds = new Weeds()
	const put = (parts: BufferGeometry[], at: Vector3, s: number, ry = 0, rz = 0) => { for (const g of parts) solid.push(place(g, at.x, at.y, at.z, s, 0.08, ry, rz)) }
	const boulder = (at: Vector3, sx: number, sy: number) => solid.push(place(rock(r), at.x, at.y, at.z, sx, 0, r() * 6, (r() - 0.5) * 0.4, sy))
	const anemone = (at: Vector3, s: number, low: string, high: string) => {
		for (let i = 0; i < (quality ? 17 : 10); i++) {
			const x = (r() - 0.5) * s
			weeds.strand(new Vector3(at.x + x * 0.6, at.y, at.z + (r() - 0.3) * s * 0.3), s * (0.55 + r() * 0.45), s * 0.13, 0, low, high, s * 0.13, r() * 6, x * 1.1, 6)
		}
	}
	const palettes = [["#d9536a", "#ffab8e", "#6f2458"], ["#e88a2e", "#ffd166", "#8c3a2c"], ["#8d55b8", "#d59fe0", "#3d2a72"], ["#1f9d92", "#7ee0b8", "#12506a"], ["#dd6e9e", "#ffc0cc", "#7c2f70"]] satisfies [string, string, string][]
	const [rose, amber, violet, teal, pink] = palettes

	const dPost = 9.4
	for (const side of [-1, 1]) {
		const edgeX = side < 0 ? 0 : W
		const at = (inward: number, y: number, d = dPost) => stand(edgeX - side * inward * U, y, d)
		const s = units(U, dPost)
		const crest = edge - view * (side < 0 ? (wide ? 0.14 : 0.05) : (wide ? 0.3 : 0.14))
		// Stacked rock down past the sea bed.
		for (let k = 0; k < 6; k++) {
			const y = crest + U * (0.45 + k * 0.6)
			boulder(at(0.1 + k * 0.12 + r() * 0.18, y, dPost + 0.1), s * (0.5 + k * 0.07), s * (0.45 + k * 0.03))
		}
		const [a, b, c] = side < 0 ? [rose, amber, teal] : [violet, pink, amber]
		put(branch(r, ...a), at(0.2, crest + U * 0.12), s * (wide ? 1.05 : 0.9), 0, side * 0.12)
		put(tubeCoral(r, ...b), at(0.68, crest + U * 0.55, dPost - 0.5), s * 0.72, side * 0.3, -side * 0.08)
		put([brain(...c)], at(0.2, crest + U * 0.8, dPost - 0.7), s * 0.72)
		put([brain(...(side < 0 ? pink : teal))], at(1.05, crest + U * 1.02, dPost - 0.3), s * 0.46)
		put(branch(r, ...(side < 0 ? violet : rose)), at(1.35, crest + U * 1.12, dPost + 0.3), s * 0.55, 0, -side * 0.25)
		put(starfish(side < 0 ? "#ff9a3c" : "#ff6f7d", "#ffe0b0"), at(0.55, crest + U * 0.98, dPost - 1.1), s * 0.2, r() * 6, side * 0.2)
		anemone(at(side < 0 ? 0.82 : 0.12, crest + U * 0.42, dPost - 0.6), s * 0.5, "#8a3f86", side < 0 ? "#ffb3d0" : "#9ff0d8")

		// Kelp reaching for the surface: two blades before the tower at the very edge, two behind it.
		for (const [inward, tipY, d, k] of [[wide ? 0.04 : 0.17, top * 0.45, 8.5, 0], [0.34, edge - view * (wide ? 0.2 : 0.1) + U * 0.5, 8.6, 1], [0.95, edge - view * 0.75, 10.4, 2], [1.35, edge - view * 0.3, 10.6, 3]] as const) {
			if (quality === 0 && k === 3) continue
			const x = edgeX - side * inward * U, root = stand(x, edge + U * 1.6, d), ks = units(U, d)
			const height = units(edge + U * 1.6 - tipY, d)
			weeds.strand(root, height, ks * 0.07, ks * (d < 9 ? 0.25 : 0.3), "#12504f", k % 2 ? "#c2cf58" : "#62bd7c", ks * 0.1, side * 2 + k * 1.7, -side * ks * (k < 2 ? 0.04 : 0.14), 24)
		}
		// Tufts of sea grass at the foot.
		for (let i = 0; i < 9; i++) weeds.strand(at(0.3 + r() * 1.3, crest + U * (1.15 + r() * 0.25), dPost - 0.9), s * (0.35 + r() * 0.4), s * 0.05, 0, "#1f6f60", "#9fd86a", s * 0.07, r() * 6, (r() - 0.5) * s * 0.4, 7)
	}

	// The treasure chest rests on a ledge just past the far edge, half sunk in sand.
	{
		const d = 9.0, w = units(wide ? U * 0.58 : U, d) / 1.4
		// A short landscape screen has no room above the table, so it sits out to the side.
		const short = H < 520
		const cx = W * (short ? 0.12 : wide ? 0.3 : 0.315), cy = short ? H * 0.47 : edge + (wide ? view * 0.06 : 0)
		const parts = chest(r).map(g => place(g, 0, 0, 0, 1, 0, 0.35, -0.12))
		const at = stand(cx, cy, d)
		for (const g of parts) solid.push(place(g, at.x, at.y, at.z, w, 0.14))
		for (const [dx, dy, k] of [[-0.75, 0.1, 0.5], [0.8, 0.06, 0.42], [0.15, 0.3, 0.6]] as const) boulder(stand(cx + dx * U * 0.8, cy + dy * U, d - 0.15), w * k, w * k * 0.55)
		put(branch(r, ...pink), stand(cx - U * 0.72, cy + U * 0.08, d + 0.2), w * 0.8)
		put([brain(...teal)], stand(cx + U * 0.7, cy + U * 0.04, d + 0.1), w * 0.6)
	}
	// A second small garden balances it.
	{
		const d = 9.3, s = units(U, d), cx = W * 0.69, cy = edge - view * 0.01
		put(tubeCoral(r, ...violet), stand(cx, cy, d), s * 0.55)
		put([brain(...amber)], stand(cx + U * 0.45, cy + U * 0.08, d - 0.1), s * 0.5)
		put(branch(r, ...teal), stand(cx - U * 0.4, cy + U * 0.06, d + 0.2), s * 0.5)
		for (const dx of [-0.6, 0.1, 0.75]) boulder(stand(cx + dx * U, cy + U * 0.22, d), s * 0.32, s * 0.2)
		anemone(stand(cx + U * 0.9, cy + U * 0.1, d), s * 0.36, "#b5523a", "#ffd27a")
	}
	// Wide screens see the sea bed past both sides of the stone: small gardens grow there.
	if (wide) for (const side of [-1, 1]) {
		const d = f.dist * 1.12, s = units(U, d), edgeX = side < 0 ? 0 : W
		const at = (inward: number, y: number) => stand(edgeX - side * inward * U, y, d)
		const [a, b] = side < 0 ? [violet, amber] : [teal, rose]
		for (const [inward, y, k] of [[0.05, 0.76, 0.62], [0.6, 0.8, 0.42], [0.2, 0.9, 0.55]] as const) boulder(at(inward, H * y), s * k, s * k * 0.6)
		put(branch(r, ...a), at(0.15, H * 0.74), s * 0.75, 0, side * 0.2)
		put([brain(...b)], at(0.6, H * 0.77), s * 0.45)
		put(starfish(side < 0 ? "#ff6f7d" : "#ff9a3c", "#ffe0b0"), at(0.3, H * 0.86), s * 0.24, r() * 6, -side * 0.2)
		for (let i = 0; i < 7; i++) weeds.strand(at(0.1 + r() * 0.9, H * (0.78 + r() * 0.1)), s * (0.4 + r() * 0.45), s * 0.055, 0, "#1c5f62", "#7ec478", s * 0.08, r() * 6, (r() - 0.5) * s * 0.4, 7)
	}
	const solidGeo = mergeGeometries(solid)
	solid.forEach(g => g.dispose())
	add(solidGeo, reefMaterial(net, time), room)
	const weedMesh = add(weeds.geometry(), swayMaterial(time), room)
	weedMesh.frustumCulled = false

	// --- sea fans -------------------------------------------------------------
	const fanTex = keep(paint(512, 512, seaFan))
	const fans: BufferGeometry[] = []
	for (const [x, y, size, d, color, lean] of [
		[U * 0.82, edge + U * 0.2, 1.15, 10.2, "#d96a9c", -0.22], [W - U * 0.95, edge + U * 0.1, 1.3, 10.2, "#9b6ad0", 0.18],
		[W * 0.215, edge + U * 0.15, 0.7, 10, "#e8823c", 0.15], [W * 0.8, edge + U * 0.15, 0.62, 10, "#e0586e", -0.2],
	] as const) {
		const s = units(U * size, d)
		const g = new PlaneGeometry(s, s, 4, 6)
		g.translate(0, s / 2, 0)
		const uv = g.getAttribute("uv"), n = uv.count
		const col = new Float32Array(n * 3), c = new Color(), base = new Color(color)
		for (let i = 0; i < n; i++) c.copy(base).multiplyScalar(0.55 + uv.getY(i) * 0.65).toArray(col, i * 3)
		g.setAttribute("color", new BufferAttribute(col, 3))
		g.rotateZ(lean)
		const at = stand(x, y, d)
		g.translate(at.x, at.y, at.z)
		fans.push(g)
	}
	const fanGeo = mergeGeometries(fans)
	fans.forEach(g => g.dispose())
	add(fanGeo, new ShaderMaterial({
		side: DoubleSide, vertexColors: true, uniforms: { uMap: { value: fanTex }, uTime: time },
		vertexShader: /* glsl */ `uniform float uTime; varying vec2 vU; varying vec3 vC;
		void main() { vU = uv; vC = color; vec3 p = position; p.x += sin(uTime * 0.7 + position.x * 2.0) * uv.y * uv.y * 0.07; ${VERT_OUT} }`,
		fragmentShader: /* glsl */ `uniform sampler2D uMap; varying vec2 vU; varying vec3 vC;
		void main() { if (texture2D(uMap, vU).a < 0.45) discard; gl_FragColor = vec4(vC, 1.0); ${FRAG_END} }`,
	}), room).frustumCulled = false

	// --- the table: a broad sandy stone ----------------------------------------
	const seg = 72, tv: number[] = [], tr: number[] = [], ti: number[] = []
	const rim = (a: number, k: number): [number, number] => {
		const c = Math.cos(a), s = Math.sin(a), e = 0.86
		return [Math.sign(c) * Math.abs(c) ** e * T.rx * k, T.cz + Math.sign(s) * Math.abs(s) ** e * T.rz * k]
	}
	tv.push(0, 0, T.cz)
	tr.push(0)
	for (const [k, y, v] of [[0.55, 0, 0.55], [0.975, 0, 0.975], [1, -0.045, 1], [0.985, -0.42, 1.2]] as const) for (let i = 0; i < seg; i++) {
		const [x, z] = rim((i / seg) * Math.PI * 2, k)
		tv.push(x, y, z)
		tr.push(v)
	}
	for (let i = 0; i < seg; i++) {
		const j = (i + 1) % seg
		ti.push(0, 1 + j, 1 + i)
		for (let q = 0; q < 3; q++) {
			const a = 1 + q * seg + i, b = 1 + q * seg + j
			ti.push(a, b, a + seg, b, b + seg, a + seg)
		}
	}
	const tableGeo = new BufferGeometry()
	tableGeo.setAttribute("position", new BufferAttribute(new Float32Array(tv), 3))
	tableGeo.setAttribute("aR", new BufferAttribute(new Float32Array(tr), 1))
	tableGeo.setIndex(ti)
	add(tableGeo, new ShaderMaterial({
		side: DoubleSide,
		uniforms: { uMap: { value: sandTex }, uNet: { value: net }, uTime: time, uSize: { value: new Vector3(T.rx, T.rz, T.cz) } },
		vertexShader: /* glsl */ `attribute float aR; varying vec3 vP; varying float vR; void main() { vec3 p = position; vP = p; vR = aR; ${VERT_OUT} }`,
		fragmentShader: /* glsl */ `
		uniform sampler2D uMap, uNet; uniform float uTime; uniform vec3 uSize; varying vec3 vP; varying float vR;
		void main() {
			vec3 c = texture2D(uMap, vP.xz * vec2(0.19, -0.19)).rgb;
			vec2 n = vec2(vP.x / uSize.x, (vP.z - uSize.z) / uSize.y);
			// Sun on the far left; the near side sinks into cool water behind your hand.
			float pool = exp(-dot(n - vec2(-0.3, -0.55), n - vec2(-0.3, -0.55)) * 1.5);
			c *= mix(vec3(0.44, 0.50, 0.66), vec3(1.12, 1.05, 0.9), pool);
			// Caustics: faint where cards rest, a little livelier out by the rim.
			vec2 q = vP.xz * 0.27 + vec2(sin(vP.z * 1.3 + uTime * 0.3), cos(vP.x * 1.1 + uTime * 0.24)) * 0.03;
			float net = min(texture2D(uNet, q + uTime * vec2(0.014, 0.009)).r, texture2D(uNet, q * 0.77 + 0.41 - uTime * vec2(0.011, 0.015)).r);
			float calm = smoothstep(1.5, 3.2, length(vec2(vP.x, vP.z * 1.15)));
			c += vec3(0.55, 0.95, 0.82) * net * mix(0.05, 0.22, calm) * smoothstep(1.0, -0.5, n.y);
			// Smooth worn lip and the shaded side of the stone.
			c += vec3(0.6, 0.85, 0.75) * smoothstep(0.962, 0.995, vR) * (1.0 - step(1.001, vR)) * 0.2 * smoothstep(0.6, -0.4, n.y);
			c = mix(c, c * vec3(0.3, 0.42, 0.62), smoothstep(1.0, 1.05, vR));
			gl_FragColor = vec4(c, 1.0);
			${FRAG_END}
		}`,
	}))

	const under = add(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map: dot, color: "#031a2c", transparent: true, depthWrite: false, opacity: 0.9 }))
	under.quaternion.copy(ROOM).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2))
	under.scale.set(T.rx * 3.6, T.rz * 3.8, 1)
	under.position.set(0.5, floorY + 0.03, T.cz * 0.4 - 0.6).applyQuaternion(ROOM)

	const shellTex = keep(paint(1024, 760, shell))
	shellTex.anisotropy = 8
	const mat = add(new PlaneGeometry(4.45, 3.3), new MeshBasicMaterial({ map: shellTex, transparent: true, depthWrite: false }))
	mat.rotation.x = -Math.PI / 2
	mat.position.set((PILE_X + DECK_X) / 2, 0.004, -0.02)
	mat.renderOrder = 1

	// --- coral rim, shells and starfish on the table ----------------------------
	const bits: BufferGeometry[] = []
	const bead = [["#c9697c", "#f0a899", "#6d3a6a"], ["#7d6aae", "#b3a2d6", "#43386e"], ["#3b8f8c", "#86c8b4", "#1f4c62"], ["#c98a52", "#efc084", "#76483f"]] satisfies [string, string, string][]
	const beads = 120
	for (let i = 0; i < beads; i++) {
		const a = (i / beads) * Math.PI * 2 + r() * 0.02, [x, z] = rim(a, 0.992 + r() * 0.012)
		if (z > T.cz + T.rz * 0.6) continue
		const s = 0.085 + r() * 0.085 + (i % 9 === 0 ? 0.07 : 0)
		bits.push(place(rock(r, ...bead[Math.floor(i / 3 + r()) % 4]!, 9), x, -0.03, z, s, 0, r() * 6, 0, s * 0.7))
	}
	const sideX = Math.min(T.rx * 0.8, (W * 0.43) / px)
	const beside = sideX > 2.6
	const lay = (parts: BufferGeometry[], x: number, z: number, s: number, yaw: number) => { for (const g of parts) bits.push(place(g, x, 0.008, z, s, 0, yaw, 0)) }
	lay(starfish("#f0793f", "#ffd9a8"), -sideX, beside ? 0.7 : 1.72, beside ? 0.36 : 0.27, 0.5)
	lay([scallop("#c56a86", "#f7cfc0")], -sideX + 0.36, beside ? 1.24 : 2.14, 0.22, -0.5)
	lay([pearl()], -sideX + 0.12, beside ? 1.34 : 2.2, 0.075, 0)
	if (beside) {
		lay([scallop("#7f70b4", "#d8d0f0")], sideX, 0.62, 0.34, 0.6)
		lay(starfish("#d94f78", "#ffc8d0"), sideX - 0.34, 1.24, 0.2, 2.1)
		lay([pearl()], sideX + 0.24, 1.06, 0.08, 0)
	}
	const bitGeo = mergeGeometries(bits)
	bits.forEach(g => g.dispose())
	add(bitGeo, reefMaterial(net, { value: 0 }))

	// --- creatures ---------------------------------------------------------------
	/** Just beyond the far edge, so nothing swims in front of a card. */
	const swim = project(f, 0, 0, T.cz - T.rz).depth + 0.25
	const fishTex = keep(paint(256, 384, fishSheet))
	const schools = [
		{ n: quality ? 5 : 3, row: 0, y: 0.3, size: 0.34, depth: swim, speed: 0.022, dir: 1, at: 0.3 },
		{ n: quality ? 4 : 2, row: 1, y: 0.72, size: 0.28, depth: swim + 0.7, speed: 0.017, dir: -1, at: 0.14 },
		{ n: quality === 2 ? 3 : 0, row: 2, y: 0.02, size: 0.23, depth: swim + 2, speed: 0.013, dir: 1, at: 0.76 },
	]
	const count = schools.reduce((n, s) => n + s.n, 0)
	const fishGeo = new PlaneGeometry(1, 0.5, 8, 1)
	const rows = new Float32Array(count * 2)
	const members = schools.flatMap(s => Array.from({ length: s.n }, (_, i) => ({ s, dx: (i % 3) * 0.3 + i * 0.22 + r() * 0.15, dy: ((i % 3) - 1) * 0.24 + r() * 0.12, k: 0.75 + r() * 0.45, ph: r() * 6 })))
	members.forEach((m, i) => rows.set([m.s.row, m.ph], i * 2))
	fishGeo.setAttribute("aFish", new InstancedBufferAttribute(rows, 2))
	const fishMat = new ShaderMaterial({
		side: DoubleSide, transparent: true, depthWrite: false, uniforms: { uMap: { value: fishTex }, uTime: time },
		vertexShader: /* glsl */ `attribute vec2 aFish; uniform float uTime; varying vec2 vU;
		void main() {
			vU = vec2(uv.x, (uv.y + 2.0 - aFish.x) / 3.0);
			vec3 p = position;
			p.y += sin(uTime * 6.0 + aFish.y + uv.x * 4.0) * (1.0 - uv.x) * (1.0 - uv.x) * 0.09;
			gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
		}`,
		fragmentShader: /* glsl */ `uniform sampler2D uMap; varying vec2 vU;
		void main() {
			vec4 t = texture2D(uMap, vU);
			if (t.a < 0.05) discard;
			gl_FragColor = vec4(mix(t.rgb, vec3(0.07, 0.36, 0.45), 0.14), t.a);
			${FRAG_END}
		}`,
	})
	const fish = keep(new InstancedMesh(keep(fishGeo), keep(fishMat), count))
	fish.frustumCulled = false
	fish.renderOrder = 1
	group.add(fish)

	const turtleTex = keep(paint(512, 256, turtleSheet))
	const turtle = add(turtleGeometry(), new ShaderMaterial({
		side: DoubleSide, transparent: true, depthWrite: false, uniforms: { uMap: { value: turtleTex }, uTime: time },
		vertexShader: /* glsl */ `attribute vec2 aPivot, aFlap; uniform float uTime; varying vec2 vU;
		void main() {
			vU = uv;
			float a = sin(uTime * 1.5 + aFlap.y) * aFlap.x, c = cos(a), s = sin(a);
			vec2 d = position.xy - aPivot;
			vec3 p = vec3(aPivot + vec2(c * d.x - s * d.y, s * d.x + c * d.y), position.z);
			${VERT_OUT}
		}`,
		fragmentShader: /* glsl */ `uniform sampler2D uMap; varying vec2 vU;
		void main() {
			vec4 t = texture2D(uMap, vU);
			if (t.a < 0.05) discard;
			gl_FragColor = vec4(mix(t.rgb, vec3(0.07, 0.36, 0.45), 0.12), t.a);
			${FRAG_END}
		}`,
	}))
	turtle.frustumCulled = false
	turtle.renderOrder = 2
	const turtleSize = units(Math.min(U * (wide ? 0.5 : 0.62), 90), swim + 0.1)

	// --- light, bubbles and drifting specks -------------------------------------
	let shafts: Mesh | null = null
	if (quality > 0) {
		shafts = flat(keep(paint(256, 256, beams)), units(W * 1.05, 7.6), units(H * 0.66, 7.6), spot(W * 0.47, H * 0.29, 7.6))
		const m = shafts.material as MeshBasicMaterial
		m.blending = AdditiveBlending
		m.color.set("#c4ffe8")
		m.opacity = 0.17
		shafts.renderOrder = 3
	}
	const up = new Vector3(0, 1, 0).applyQuaternion(CAM)
	const bubbles: Speck[] = []
	// Strings of bubbles rise by the sides, never through the middle where the cards are.
	const vents = [[wide ? 0.11 : 0.05, edge + U * 0.6], [wide ? 0.33 : 0.31, edge - view * 0.08], [wide ? 0.91 : 0.95, edge + U * 0.4], [wide ? 0.72 : 0.7, edge - view * 0.05]] as const
	vents.forEach(([x, y], v) => {
		const d = 8.6
		for (let i = 0; i < (quality === 2 ? 9 : 5); i++) bubbles.push({ p: spot(x * W + (r() - 0.5) * U * 0.2, y, d), size: (v % 2 ? 7 : 9) + r() * r() * 15, color: "#ffffff", seed: (i / 9 + v * 0.23 + r() * 0.06) % 1, rise: units(y - top * 0.3, d) })
	})
	const bubbleTex = keep(paint(64, 64, bubble))
	const rising = specks(bubbles, bubbleTex, up, time, false)
	rising.renderOrder = 4
	const motes = specks(Array.from({ length: quality === 2 ? 30 : 16 }, () => {
		const y = top + r() * (edge - top) * 1.1
		return { p: spot(r() * W, y, f.dist * (0.9 + r() * 0.4)), size: 5 + r() * 8, color: r() < 0.6 ? "#d8fff0" : "#fff6c8", seed: r(), rise: 0 }
	}), dot, up, time, true)
	motes.renderOrder = 4
	for (const p of [rising, motes]) {
		keep(p.geometry)
		keep(p.material as Material)
		group.add(p)
	}

	const m4 = new Matrix4(), at = new Vector3(), scale = new Vector3(), tilt = new Quaternion(), qz = new Quaternion(), Z = new Vector3(0, 0, 1)
	const update = (t: number, pixelRatio: number) => {
		time.value = t
		for (const p of [rising, motes]) (p.material as ShaderMaterial).uniforms.uScale!.value = pixelRatio * f.dist * Math.min(1.3, Math.max(0.8, H / 844))
		for (let i = 0; i < members.length; i++) {
			const m = members[i]!, s = m.s, size = units(U * s.size * m.k, s.depth)
			const u = (s.at + t * s.speed) % 1
			const head = s.dir > 0 ? u * 1.6 - 0.3 : 1.3 - u * 1.6
			const x = head * W - s.dir * m.dx * U * s.size * 1.7 + Math.sin(t * 0.9 + m.ph) * 5
			const y = top + view * s.y + m.dy * U * s.size * 2 + Math.sin(t * 0.6 + m.ph) * 8 + Math.sin(t * 0.2 + s.row * 2) * view * 0.07
			spotInto(f, x, y, s.depth, at)
			tilt.copy(CAM).multiply(qz.setFromAxisAngle(Z, Math.sin(t * 0.6 + m.ph + 1.2) * 0.09))
			fish.setMatrixAt(i, m4.compose(at, tilt, scale.set(size * s.dir, size, size)))
		}
		fish.instanceMatrix.needsUpdate = true
		// The turtle glides across, then is away for a while.
		const u = (0.52 + t * 0.022) % 1.7
		spotInto(f, (u * 1.5 - 0.25) * W, top + view * (wide ? 0.08 : 0.2) + Math.sin(t * 0.33) * view * 0.09, swim + 0.1, turtle.position)
		turtle.quaternion.copy(CAM).multiply(qz.setFromAxisAngle(Z, 0.1 + Math.sin(t * 0.45) * 0.08))
		turtle.scale.setScalar(turtleSize)
		near.position.copy(nearHome)
		near.position.x += Math.sin(t * 0.22) * 0.12
		if (shafts) (shafts.material as MeshBasicMaterial).opacity = 0.16 + 0.05 * Math.sin(t * 0.45)
	}
	update(0, 1)
	return { group, update, dispose: () => { for (const x of trash) x.dispose() } }
}
