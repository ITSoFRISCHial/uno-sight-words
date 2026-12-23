import {
	AdditiveBlending, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, Euler, Group, InstancedMesh, LatheGeometry, type Material,
	Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Points, Quaternion, ShaderMaterial, SphereGeometry, type Texture, TorusGeometry, Vector2, Vector3,
} from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"
import { DECK_X, type Framing, PILE_X, PITCH, project, type TableLayout } from "../../layout"
import type { Quality } from "../types"
import { bark, beams, boards, bough, dapple, farForest, mat, nearForest, paint, rng, softDot } from "./paint"

/*
 * The scenery is composed like a stage set: `spot(px, py, depth)` finds the point that appears at a
 * given pixel of the normal view, so the sun, bunting and lanterns frame the table at any screen shape.
 */
const SIN = Math.sin(PITCH), COS = Math.cos(PITCH)
/** The room leans away from the viewer so the horizon shows above a table seen from high up. */
const RAKE = (-36 * Math.PI) / 180
const CAM = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -PITCH)
const ROOM = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), RAKE)

const spotFor = (f: Framing) => (px: number, py: number, depth: number): Vector3 => new Vector3(
	((px - f.cx) * depth) / f.focal,
	f.dist * SIN - depth * SIN + ((f.cy - py) * depth * COS) / f.focal,
	f.dist * COS - depth * COS - ((f.cy - py) * depth * SIN) / f.focal,
)

const tint = (g: BufferGeometry, color: string | ((x: number, y: number, z: number) => Color)): BufferGeometry => {
	const p = g.getAttribute("position"), out = new Float32Array(p.count * 3), c = new Color()
	for (let i = 0; i < p.count; i++) {
		if (typeof color === "string") c.set(color); else c.copy(color(p.getX(i), p.getY(i), p.getZ(i)))
		c.toArray(out, i * 3)
	}
	const flat = g.index ? g.toNonIndexed() : g
	if (g.index) {
		const idx = g.index, exp = new Float32Array(idx.count * 3)
		for (let i = 0; i < idx.count; i++) for (let k = 0; k < 3; k++) exp[i * 3 + k] = out[idx.getX(i) * 3 + k]!
		flat.setAttribute("color", new BufferAttribute(exp, 3))
	} else flat.setAttribute("color", new BufferAttribute(out, 3))
	flat.deleteAttribute("uv")
	flat.deleteAttribute("normal")
	return flat
}

/** Painted form shading: sun from the left, darker underneath. */
const shaded = (base: string, lit: string, dark: string, r: number) => (x: number, _y: number, z: number) => {
	const l = Math.max(-1, Math.min(1, (-x * 0.75 + z * 0.35) / r))
	return new Color(base).lerp(new Color(l > 0 ? lit : dark), Math.abs(l) * 0.75)
}

const lantern = (): BufferGeometry => {
	const parts: BufferGeometry[] = []
	const metal = shaded("#4a3220", "#b98a4c", "#1d120a", 0.3)
	const glass = new LatheGeometry([[0, -0.24], [0.17, -0.24], [0.23, -0.1], [0.24, 0.06], [0.17, 0.22], [0, 0.22]].map(([x, y]) => new Vector2(x, y)), 18)
	parts.push(tint(glass, (x, y, z) => new Color("#ffb545").lerp(new Color("#fff3c4"), Math.max(0, 1 - Math.hypot(x * 0.4, y * 3.2, z * 0.2)))))
	const cap = new LatheGeometry([[0, 0.42], [0.05, 0.41], [0.07, 0.34], [0.22, 0.27], [0.27, 0.22], [0.25, 0.2], [0, 0.2]].map(([x, y]) => new Vector2(x, y)), 18)
	parts.push(tint(cap, metal))
	const base = new LatheGeometry([[0, -0.23], [0.22, -0.23], [0.25, -0.27], [0.25, -0.33], [0.2, -0.36], [0, -0.36]].map(([x, y]) => new Vector2(x, y)), 18)
	parts.push(tint(base, metal))
	for (let i = 0; i < 6; i++) {
		const a = (i / 6) * Math.PI * 2 + 0.3, bar = new CylinderGeometry(0.013, 0.013, 0.5, 5)
		bar.translate(Math.cos(a) * 0.245, 0, Math.sin(a) * 0.245)
		parts.push(tint(bar, metal))
	}
	const ring = new TorusGeometry(0.06, 0.014, 6, 14)
	ring.translate(0, 0.47, 0)
	parts.push(tint(ring, "#8a6236"))
	const rope = new CylinderGeometry(0.018, 0.018, 7, 6)
	rope.translate(0, 4.02, 0)
	parts.push(tint(rope, "#9a7747"))
	const merged = mergeGeometries(parts)
	parts.forEach(p => p.dispose())
	return merged
}

const swayMaterial = () => new ShaderMaterial({
	side: DoubleSide, vertexColors: true, uniforms: { uTime: { value: 0 } },
	vertexShader: /* glsl */ `
	attribute float aLoose; uniform float uTime; varying vec3 vC;
	void main() {
		vC = color; vec3 p = position;
		p.z += sin(uTime * 1.5 + p.x * 1.7) * aLoose * 0.09;
		p.x += sin(uTime * 1.1 + p.x * 0.9) * aLoose * 0.035;
		gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
	}`,
	fragmentShader: /* glsl */ `varying vec3 vC; void main() { gl_FragColor = vec4(vC, 1.0);
			#include <colorspace_fragment>
	}`,
})

/** Flags on a sagging string from a to b, in room axes, plus the positions of fairy lights along it. */
const bunting = (a: Vector3, b: Vector3, sag: number, flag: number): { geo: BufferGeometry; lights: Vector3[] } => {
	const pos: number[] = [], col: number[] = [], loose: number[] = [], lights: Vector3[] = []
	const colors = ["#b9503c", "#d79a3c", "#3f7f78", "#efe0bd", "#7d9148"].map(c => new Color(c))
	const at = (t: number) => a.clone().lerp(b, t).addScaledVector(new Vector3(0, -1, 0), sag * 4 * t * (1 - t))
	const v = (p: Vector3, c: Color, l: number) => { pos.push(p.x, p.y, p.z); col.push(c.r, c.g, c.b); loose.push(l) }
	const len = a.distanceTo(b), n = Math.max(5, Math.round(len / (flag * 1.32)))
	const rope = new Color("#c9a877")
	for (let i = 0; i < n * 3; i++) {
		const p = at(i / (n * 3)), q = at((i + 1) / (n * 3)), h = new Vector3(0, flag * 0.045, 0)
		v(p, rope, 0); v(q, rope, 0); v(p.clone().add(h), rope, 0)
		v(q, rope, 0); v(q.clone().add(h), rope, 0); v(p.clone().add(h), rope, 0)
	}
	for (let i = 0; i < n; i++) {
		const c = (i + 0.5) / n, w = (flag * 0.44) / len
		const l = at(c - w), r = at(c + w), tip = at(c).add(new Vector3(0, -flag * 1.05, 0.02)), k = colors[i % colors.length]!
		const top = k.clone().multiplyScalar(0.72)
		v(l, top, 0); v(tip, k, 1); v(r, top, 0)
		if (i) lights.push(at(i / n).add(new Vector3(0, -flag * 0.12, 0.05)))
	}
	const geo = new BufferGeometry()
	geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3))
	geo.setAttribute("color", new BufferAttribute(new Float32Array(col), 3))
	geo.setAttribute("aLoose", new BufferAttribute(new Float32Array(loose), 1))
	return { geo, lights }
}

const glowPoints = (points: { p: Vector3; size: number; color: string; seed: number }[], drift: number, tex: Texture): Points => {
	const g = new BufferGeometry(), n = points.length
	const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), dat = new Float32Array(n * 2)
	points.forEach(({ p, size, color, seed }, i) => { p.toArray(pos, i * 3); new Color(color).toArray(col, i * 3); dat[i * 2] = size; dat[i * 2 + 1] = seed })
	g.setAttribute("position", new BufferAttribute(pos, 3))
	g.setAttribute("color", new BufferAttribute(col, 3))
	g.setAttribute("aData", new BufferAttribute(dat, 2))
	const m = new Points(g, new ShaderMaterial({
		transparent: true, depthWrite: false, blending: AdditiveBlending, vertexColors: true,
		uniforms: { uTime: { value: 0 }, uTex: { value: tex }, uScale: { value: 1 }, uDrift: { value: drift } },
		vertexShader: /* glsl */ `
		attribute vec2 aData; uniform float uTime, uScale, uDrift; varying vec4 vC;
		void main() {
			vec3 p = position; float s = aData.y * 6.2831853;
			p += uDrift * vec3(sin(uTime * 0.23 + s * 3.0), sin(uTime * 0.31 + s * 5.0) * 0.7, cos(uTime * 0.19 + s * 7.0));
			float tw = 0.62 + 0.38 * sin(uTime * (0.8 + aData.y) + s * 9.0);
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

export type Treehouse = { group: Group; update: (t: number, pixelRatio: number) => void; dispose: () => void }

export const buildTreehouse = (layout: TableLayout, quality: Quality): Treehouse => {
	const f = layout.home, W = f.width, H = f.height, top = layout.insets.top
	const spot = spotFor(f), group = new Group()
	const trash: { dispose: () => void }[] = []
	const keep = <T extends { dispose: () => void }>(x: T): T => { trash.push(x); return x }
	const add = (g: BufferGeometry, m: Material | Material[], parent: Group = group) => {
		keep(g)
		for (const k of Array.isArray(m) ? m : [m]) keep(k)
		const mesh = new Mesh(g, m)
		parent.add(mesh)
		return mesh
	}
	const flat = (map: Texture, w: number, h: number, at: Vector3, o: { transparent?: boolean } = {}) => {
		const m = add(new PlaneGeometry(w, h), new MeshBasicMaterial({ map, depthWrite: !o.transparent, transparent: !!o.transparent }))
		m.position.copy(at)
		m.quaternion.copy(CAM)
		return m
	}
	const T = layout.table, wide = W > H, r = rng(3)
	const px = f.focal / f.dist
	/** Screen y of the far table edge: everything above it is the view. */
	const edge = project(f, 0, 0, T.cz - T.rz).y

	// --- forest -----------------------------------------------------------
	const sunX = 0.3
	const farH = H * 1.02, farW = Math.max(W * 1.06, farH * 1.25), dFar = 40
	const texW = quality ? 2048 : 1024, texH = Math.round((texW * farH) / farW)
	const far = keep(paint(texW, texH, (c, w, h) => farForest(c, w, h, 0.5 + ((sunX - 0.5) * W) / farW)))
	const horizon = Math.max(top + 26, edge * 0.42)
	flat(far, (farW * dFar) / f.focal, (farH * dFar) / f.focal, spot(W / 2, horizon + farH * 0.24, dFar)).renderOrder = -10
	const nearW = Math.max(W * 1.1, 760), nearH = Math.max(H * 0.62, 300), dNear = 22
	const nearTex = keep(paint(texW, Math.round((texW * nearH) / nearW), (c, w, h) => nearForest(c, w, h, sunX)))
	const near = flat(nearTex, (nearW * dNear) / f.focal, (nearH * dNear) / f.focal, spot(W / 2, edge * 0.78 + nearH * 0.32, dNear), { transparent: true })
	near.renderOrder = -9
	const nearHome = near.position.clone()

	// --- deck of the treehouse ----------------------------------------------
	const room = new Group()
	room.quaternion.copy(ROOM)
	group.add(room)
	const toRoom = (v: Vector3) => v.clone().applyQuaternion(ROOM.clone().invert())
	const floorY = -2.6, railZ = -6.2
	const floorTex = keep(paint(1024, 1024, (c, w, h) => {
		boards(c, w, h, 12, ["#4b2c18", "#5f3a20", "#714829"], 12, false)
		const g = c.createLinearGradient(0, 0, 0, h)
		g.addColorStop(0, "rgba(255,176,84,.34)")
		g.addColorStop(0.45, "rgba(60,24,8,.12)")
		g.addColorStop(1, "rgba(24,9,3,.62)")
		c.fillStyle = g
		c.fillRect(0, 0, w, h)
	}))
	const floor = add(new PlaneGeometry(24, 15), new MeshBasicMaterial({ map: floorTex }), room)
	floor.rotation.x = -Math.PI / 2
	floor.position.set(0, floorY, railZ + 7.5)

	const barkTex = keep(paint(256, 1024, bark, true))
	const wood: BufferGeometry[] = []
	const beam = (a: Vector3, b: Vector3, radius: number, base: string, lit: string, dark: string, seg = 9) => {
		const g = new CylinderGeometry(radius * 0.94, radius, a.distanceTo(b), seg, 4)
		const wob = rng(Math.round(a.x * 91 + b.y * 37))
		const p = g.getAttribute("position")
		for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (0.94 + wob() * 0.12), p.getY(i), p.getZ(i) * (0.94 + wob() * 0.12))
		const t = tint(g, shaded(base, lit, dark, radius))
		t.applyMatrix4(new Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), b.clone().sub(a).normalize()), new Vector3(1, 1, 1)))
		wood.push(t)
	}
	// Railing of rough branches, visible either side of the table on wide screens.
	const railTop = floorY + 2.5, tones = ["#7a4d2a", "#e0a256", "#3a2110"] as const
	for (const y of [railTop, floorY + 0.55]) for (let x = -12; x < 12; x += 3) beam(new Vector3(x, y, railZ), new Vector3(x + 3.05, y + (r() - 0.5) * 0.1, railZ), y === railTop ? 0.15 : 0.1, ...tones)
	for (let x = -12; x <= 12; x += 1) beam(new Vector3(x + (r() - 0.5) * 0.2, floorY + 0.4, railZ + 0.02), new Vector3(x + (r() - 0.5) * 0.3, railTop, railZ), x % 3 === 0 ? 0.13 : 0.065, ...tones, 7)

	// Trunk posts that frame the view near the screen edges.
	const dPost = 9.2, postR = wide ? 0.5 : 0.3
	const leftX = W * (wide ? 0.035 : 0.0), rightX = W * (wide ? 0.965 : 1.0)
	const barkMat = keep(new ShaderMaterial({
		uniforms: { uMap: { value: barkTex } },
		vertexShader: /* glsl */ `varying vec2 vU; varying vec3 vN; void main() { vU = uv; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
		fragmentShader: /* glsl */ `uniform sampler2D uMap; varying vec2 vU; varying vec3 vN;
		void main() {
			vec3 c = texture2D(uMap, vU * vec2(2.0, 3.0)).rgb;
			c *= 0.42 + 0.55 * smoothstep(-0.2, 1.0, vN.z);
			c += vec3(1.0, 0.62, 0.24) * smoothstep(0.5, 1.0, 1.0 - vN.z) * smoothstep(0.2, -0.9, vN.x) * 0.26;
			gl_FragColor = vec4(c, 1.0);
			#include <colorspace_fragment>
		}`,
	}))
	for (const [sx, k] of [[leftX, 1.15], [rightX, 1]] as const) {
		const g = new CylinderGeometry(postR * 0.8 * k, postR * 1.12 * k, 16, 20, 14, true)
		const p = g.getAttribute("position")
		for (let i = 0; i < p.count; i++) {
			const y = p.getY(i), a = Math.atan2(p.getZ(i), p.getX(i)), s = 1 + Math.sin(a * 3 + y * 0.5) * 0.06 + Math.sin(a * 5 - y * 1.1) * 0.035
			p.setXYZ(i, p.getX(i) * s + Math.sin(y * 0.35 + k * 9) * 0.12, y, p.getZ(i) * s)
		}
		g.computeVertexNormals()
		const post = add(g, barkMat, room)
		post.position.copy(toRoom(spot(sx, edge, dPost)))
		// Rope lashings
		for (let q = 0; q < 5; q++) {
			const ring = new TorusGeometry(postR * 1.03 * k, 0.052, 6, 22)
			ring.rotateX(Math.PI / 2 + 0.06 * (q % 2 ? 1 : -1))
			const at = toRoom(spot(sx, top + (edge - top) * 0.62, dPost))
			ring.translate(at.x, at.y - q * 0.1, at.z)
			wood.push(tint(ring, shaded("#93703f", "#c9a062", "#3f2a14", postR)))
		}
	}
	const woodGeo = mergeGeometries(wood)
	wood.forEach(g => g.dispose())
	add(woodGeo, new MeshBasicMaterial({ vertexColors: true }), room)

	// --- bunting and fairy lights -------------------------------------------
	const sway = keep(swayMaterial())
	const flagW = (wide ? 0.030 * Math.min(W, 1500) : 0.066 * W) * dPost / f.focal
	const y0 = top + (wide ? 2 : 0)
	const swag = bunting(toRoom(spot(-W * 0.02, y0 - 4, dPost - 0.6)), toRoom(spot(W * 1.02, y0 - 4, dPost - 0.6)), ((wide ? 0.42 : 0.3) * (edge - top) * dPost) / f.focal, flagW)
	const flags = add(swag.geo, sway, room)
	flags.frustumCulled = false
	const dot = keep(paint(64, 64, softDot))
	const fairy = glowPoints(swag.lights.map((p, i) => ({ p, size: 34, color: "#ffc766", seed: (i * 0.37) % 1 })), 0, dot)
	keep(fairy.geometry); keep(fairy.material as Material)
	room.add(fairy)

	// --- lanterns -------------------------------------------------------------
	const lampGeo = keep(lantern()), lampMat = keep(new MeshBasicMaterial({ vertexColors: true }))
	const glowMat = keep(new MeshBasicMaterial({ map: dot, color: "#ff9d3c", transparent: true, depthWrite: false, blending: AdditiveBlending }))
	const glowGeo = keep(new PlaneGeometry(1, 1))
	const lamps: Group[] = []
	const lampPx = wide ? Math.min(74, H * 0.1) : 46, dLamp = 8.4
	for (const [sx, sy, k] of [[W * (wide ? 0.215 : 0.1), top + (edge - top) * (wide ? 0.42 : 0.72), 1], [W * (wide ? 0.8 : 0.905), top + (edge - top) * (wide ? 0.3 : 0.5), 0.86]] as const) {
		const lamp = new Group(), s = ((lampPx / 0.82) * dLamp / f.focal) * k
		const body = new Mesh(lampGeo, lampMat), glow = new Mesh(glowGeo, glowMat)
		// Swing from a point high on the rope.
		const pivot = 5
		body.position.y = -pivot
		glow.position.y = -pivot
		glow.scale.setScalar(2.9)
		glow.quaternion.copy(ROOM).invert().multiply(CAM)
		glow.renderOrder = 2
		lamp.add(body, glow)
		lamp.scale.setScalar(s)
		lamp.position.copy(toRoom(spot(sx, sy, dLamp))).add(new Vector3(0, pivot * s, 0))
		room.add(lamp)
		lamps.push(lamp)
	}

	// --- table ------------------------------------------------------------------
	const seg = 72, tv: number[] = [], tr: number[] = [], ti: number[] = []
	const rim = (a: number, k: number): [number, number] => {
		const c = Math.cos(a), s = Math.sin(a), e = 0.86
		return [Math.sign(c) * Math.abs(c) ** e * T.rx * k, T.cz + Math.sign(s) * Math.abs(s) ** e * T.rz * k]
	}
	tv.push(0, 0, T.cz); tr.push(0)
	for (const [k, y, v] of [[0.55, 0, 0.55], [0.975, 0, 0.975], [1, -0.035, 1], [1, -0.3, 1.2]] as const) for (let i = 0; i < seg; i++) {
		const [x, z] = rim((i / seg) * Math.PI * 2, k)
		tv.push(x, y, z); tr.push(v)
	}
	for (let i = 0; i < seg; i++) {
		const j = (i + 1) % seg
		ti.push(0, 1 + j, 1 + i)
		for (let q = 0; q < 3; q++) { const a = 1 + q * seg + i, b = 1 + q * seg + j; ti.push(a, b, a + seg, b, b + seg, a + seg) }
	}
	const tableGeo = new BufferGeometry()
	tableGeo.setAttribute("position", new BufferAttribute(new Float32Array(tv), 3))
	tableGeo.setAttribute("aR", new BufferAttribute(new Float32Array(tr), 1))
	tableGeo.setIndex(ti)
	const planks = keep(paint(1024, 1024, (c, w, h) => boards(c, w, h, 9, ["#8a5529", "#9d6531", "#ad743c", "#a06a37"], 31), true))
	planks.anisotropy = 8
	const dap = keep(paint(256, 256, dapple, true))
	const tableMat = new ShaderMaterial({
		side: DoubleSide,
		uniforms: { uMap: { value: planks }, uDap: { value: dap }, uTime: { value: 0 }, uSize: { value: new Vector3(T.rx, T.rz, T.cz) } },
		vertexShader: /* glsl */ `attribute float aR; varying vec3 vP; varying float vR; void main() { vP = position; vR = aR; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
		fragmentShader: /* glsl */ `
		uniform sampler2D uMap, uDap; uniform float uTime; uniform vec3 uSize; varying vec3 vP; varying float vR;
		void main() {
			vec3 c = texture2D(uMap, vP.xz * vec2(0.125, -0.125) + 0.03).rgb;
			vec2 n = vec2(vP.x / uSize.x, (vP.z - uSize.z) / uSize.y);
			// Sun pools at the far left; the near side falls into warm shade behind your hand.
			float pool = exp(-dot(n - vec2(-0.35, -0.55), n - vec2(-0.35, -0.55)) * 1.25);
			c *= mix(vec3(0.62, 0.50, 0.46), vec3(1.18, 1.06, 0.88), pool);
			vec2 q = mat2(0.86, 0.5, -0.5, 0.86) * vP.xz * 0.17;
			float d = texture2D(uDap, q + vec2(sin(uTime * 0.21), cos(uTime * 0.17)) * 0.014).r * texture2D(uDap, q * 0.63 + 0.4 - vec2(cos(uTime * 0.13), sin(uTime * 0.19)) * 0.016).r;
			c += vec3(1.0, 0.70, 0.34) * smoothstep(0.02, 0.28, d) * 0.20 * smoothstep(1.0, -0.6, n.y);
			// Rounded, worn edge that catches the light.
			c += vec3(1.0, 0.76, 0.42) * smoothstep(0.972, 0.99, vR) * (1.0 - step(1.001, vR)) * 0.2 * smoothstep(0.5, -0.4, n.y);
			c *= 1.0 - 0.72 * smoothstep(1.0, 1.06, vR);
			gl_FragColor = vec4(c, 1.0);
			#include <colorspace_fragment>
		}`,
	})
	add(tableGeo, tableMat)
	// Shadow of the table on the floor
	const under = add(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map: dot, color: "#120602", transparent: true, depthWrite: false, opacity: 0.9 }))
	under.quaternion.copy(ROOM).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2))
	under.scale.set(T.rx * 4.2, T.rz * 4.4, 1)
	under.position.copy(new Vector3(0.6, floorY + 0.03, T.cz * 0.4 - 0.6).applyQuaternion(ROOM))

	const matTex = keep(paint(1024, 760, mat))
	matTex.anisotropy = 8
	const cloth = add(new PlaneGeometry(4.35, 3.23), new MeshBasicMaterial({ map: matTex, transparent: true, depthWrite: false }))
	cloth.rotation.x = -Math.PI / 2
	cloth.position.set((PILE_X + DECK_X) / 2, 0.004, 0.02)
	cloth.renderOrder = 1

	// --- small things on the table --------------------------------------------
	const bits: BufferGeometry[] = []
	const acorn = (x: number, z: number, s: number, yaw: number) => {
		const nut = new SphereGeometry(0.13, 12, 9)
		nut.scale(1, 1.25, 1)
		const cup = new SphereGeometry(0.15, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.5)
		cup.scale(1, 0.75, 1)
		cup.translate(0, 0.05, 0)
		const stem = new CylinderGeometry(0.014, 0.02, 0.1, 5)
		stem.translate(0.01, 0.2, 0)
		const set = [tint(nut, shaded("#b8742f", "#f2bd6a", "#6b3a14", 0.13)), tint(cup, shaded("#6d4524", "#b07f48", "#39210f", 0.15)), tint(stem, "#4a2c15")]
		const m = new Matrix4().compose(new Vector3(x, 0.13 * s, z), new Quaternion().setFromEuler(new Euler(1.25, yaw, 0.3)), new Vector3(s, s, s))
		for (const g of set) { g.applyMatrix4(m); bits.push(g) }
	}
	const sideX = Math.min(T.rx * 0.82, (W * 0.44) / px)
	const beside = sideX > 2.5
	acorn(-sideX, beside ? 0.75 : 1.62, 1, 0.6)
	acorn(-sideX + 0.32, beside ? 1.02 : 1.86, 0.86, 2.3)
	if (beside) acorn(sideX, 0.9, 0.95, 4)
	const bitGeo = mergeGeometries(bits)
	bits.forEach(g => g.dispose())
	add(bitGeo, new MeshBasicMaterial({ vertexColors: true }))

	// --- leaves: some resting on the table, some drifting down ---------------
	const leafGeo = new BufferGeometry()
	leafGeo.setAttribute("position", new BufferAttribute(new Float32Array([0, 0, 0, 0.5, 0.05, -0.24, 1, 0, 0, 0.5, 0.05, 0.24]), 3))
	leafGeo.setAttribute("color", new BufferAttribute(new Float32Array([0.55, 0.55, 0.55, 1, 1, 1, 0.8, 0.8, 0.8, 0.72, 0.72, 0.72]), 3))
	leafGeo.setIndex([0, 1, 2, 0, 2, 3])
	const resting = wide ? 9 : 5, falling = quality === 2 ? 7 : quality === 1 ? 4 : 0
	const leaves = new InstancedMesh(keep(leafGeo), keep(new MeshBasicMaterial({ vertexColors: true, side: DoubleSide })), resting + falling)
	leaves.frustumCulled = false
	keep(leaves)
	const leafTone = ["#8f9a3e", "#c08a32", "#b2602c", "#6f8a3c"].map(c => new Color(c))
	const m4 = new Matrix4(), eu = new Euler(), qu = new Quaternion(), sc = new Vector3(), at = new Vector3()
	for (let i = 0; i < resting; i++) {
		const a = r() * Math.PI * 2, [x, z] = rim(a, 0.7 + r() * 0.22), s = 0.2 + r() * 0.12
		leaves.setMatrixAt(i, m4.compose(at.set(x, 0.008, z), qu.setFromEuler(eu.set(0, r() * 6, 0)), sc.setScalar(s)))
	}
	for (let i = 0; i < resting + falling; i++) leaves.setColorAt(i, leafTone[i % 4]!)
	group.add(leaves)
	const drops = Array.from({ length: falling }, () => ({ x: r(), d: 7.5 + r() * 5, off: r(), v: 0.035 + r() * 0.025, s: 0.2 + r() * 0.12 }))
	const fall = (t: number) => {
		drops.forEach((l, i) => {
			const u = (l.off + t * l.v) % 1
			const p = spot(l.x * W + Math.sin(t * 0.8 + i * 2) * 26, -20 + u * (edge + 40), l.d)
			leaves.setMatrixAt(resting + i, m4.compose(p, qu.setFromEuler(eu.set(t * 0.9 + i, t * 0.6 + i * 2, Math.sin(t + i) * 0.8)), sc.setScalar(l.s * Math.min(1, u * 8, (1 - u) * 6))))
		})
		if (falling) leaves.instanceMatrix.needsUpdate = true
	}

	// --- air: sunbeams, fireflies, foreground boughs ---------------------------
	let shafts: Mesh | null = null
	if (quality > 0) {
		const beamTex = keep(paint(256, 256, beams))
		shafts = flat(beamTex, (W * 0.95 * 7.6) / f.focal, (H * 0.6 * 7.6) / f.focal, spot(W * 0.47, H * 0.28, 7.6), { transparent: true })
		const m = shafts.material as MeshBasicMaterial
		m.blending = AdditiveBlending
		m.color.set("#ffbe6a")
		m.opacity = 0.2
		shafts.renderOrder = 2
	}
	const flies = glowPoints(Array.from({ length: quality === 2 ? 34 : 18 }, () => {
		// Around the table, never over the cards.
		const y = top + r() * (f.cy + px * 0.6 - top)
		let x = r() * W
		if (y > edge && Math.abs(x - f.cx) < px * 1.9) x = f.cx + Math.sign(x - f.cx) * (px * 1.9 + r() * Math.max(10, W / 2 - px * 1.9))
		return { p: spot(x, y, f.dist * (0.72 + r() * 0.55)), size: 7 + r() * 13, color: r() < 0.7 ? "#ffd98a" : "#fff0c0", seed: r() }
	}), 0.24, dot)
	keep(flies.geometry); keep(flies.material as Material)
	flies.renderOrder = 4
	group.add(flies)

	const boughs: Mesh[] = []
	// Rooted well outside the picture, so no cut edge shows when a big hand zooms the view out.
	const out = W * 0.05 + 10, bw = (wide ? Math.min(W * 0.19, 290) : W * 0.44) + out, dB = 7
	for (const [i, sx] of [0, W].entries()) {
		const tex = keep(paint(512, 384, (c, w, h) => bough(c, w, h, 61 + i * 8)))
		const w = (bw * dB) / f.focal, g = new PlaneGeometry(w, w * 0.75)
		g.translate(w / 2, -w * 0.375, 0)
		const b = add(g, new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: DoubleSide }))
		b.position.copy(spot(sx + (i ? out : -out), top * 0.35 - 14 - bw * 0.07, dB - i * 0.2))
		b.quaternion.copy(CAM)
		b.scale.x = i ? -0.9 : 1
		b.renderOrder = 3
		boughs.push(b)
	}

	const Zaxis = new Vector3(0, 0, 1), q = new Quaternion()
	const update = (t: number, pixelRatio: number) => {
		sway.uniforms.uTime!.value = tableMat.uniforms.uTime!.value = t
		for (const p of [flies, fairy]) {
			const u = (p.material as ShaderMaterial).uniforms
			u.uTime!.value = t
			u.uScale!.value = pixelRatio * f.dist * 1.15 * Math.min(1.3, Math.max(0.8, H / 844))
		}
		lamps.forEach((l, i) => { l.rotation.z = Math.sin(t * 0.7 + i * 1.7) * 0.022; l.rotation.x = Math.sin(t * 0.53 + i) * 0.015 })
		glowMat.opacity = 0.62 + 0.05 * Math.sin(t * 2.3) + 0.04 * Math.sin(t * 5.1)
		boughs.forEach((b, i) => { b.quaternion.copy(CAM).multiply(q.setFromAxisAngle(Zaxis, Math.sin(t * 0.55 + i * 2) * 0.028 * (i ? -1 : 1))) })
		near.position.copy(nearHome)
		near.position.x += Math.sin(t * 0.25) * 0.12
		if (shafts) (shafts.material as MeshBasicMaterial).opacity = 0.19 + 0.05 * Math.sin(t * 0.4)
		fall(t)
	}
	update(0, 1)
	return { group, update, dispose: () => { for (const t of trash) t.dispose() } }
}
