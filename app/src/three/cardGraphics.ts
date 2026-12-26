import {
	AddEquation, BufferAttribute, BufferGeometry, CanvasTexture, Color, CustomBlending, DoubleSide, DynamicDrawUsage,
	InstancedBufferAttribute, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4, NormalBlending, OneFactor,
	OneMinusSrcAlphaFactor, PlaneGeometry, Quaternion, ShaderMaterial, SRGBColorSpace, Texture, Vector3,
} from "three"
import type { Card } from "../../shared/types"
import { CARD_RATIO, paintCardBack, paintCardFace } from "../cards/paintCard"
import { CARD_H } from "./layout"

export const CARD_T = 0.024
const RADIUS = 0.102

/** Rounded slab, 1 x 1.5 x CARD_T. `side`: 0 face, 1 back, 2 paper edge. */
export const createCardGeometry = (): BufferGeometry => {
	const outline: [number, number][] = []
	const hw = 0.5, hh = CARD_H / 2, seg = 6
	const corners: [number, number, number][] = [
		[hw - RADIUS, hh - RADIUS, 0], [-hw + RADIUS, hh - RADIUS, 1], [-hw + RADIUS, -hh + RADIUS, 2], [hw - RADIUS, -hh + RADIUS, 3],
	]
	for (const [x, y, q] of corners) for (let i = 0; i <= seg; i++) {
		const a = (q + i / seg) * (Math.PI / 2)
		outline.push([x + Math.cos(a) * RADIUS, y + Math.sin(a) * RADIUS])
	}
	const pos: number[] = [], nor: number[] = [], uv: number[] = [], side: number[] = [], idx: number[] = []
	const n = outline.length
	const push = (x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, s: number) => {
		pos.push(x, y, z); nor.push(nx, ny, nz); uv.push(u, v); side.push(s)
		return pos.length / 3 - 1
	}
	const z = CARD_T / 2
	for (const s of [0, 1]) {
		const d = s ? -1 : 1
		const first = push(0, 0, z * d, 0, 0, d, 0.5, 0.5, s)
		for (const [x, y] of outline) push(x, y, z * d, 0, 0, d, 0.5 + x * d, 0.5 + y / CARD_H, s)
		for (let i = 0; i < n; i++) {
			const a = first + 1 + i, b = first + 1 + ((i + 1) % n)
			if (s) idx.push(first, b, a); else idx.push(first, a, b)
		}
	}
	const start = pos.length / 3
	outline.forEach(([x, y], i) => {
		const [px, py] = outline[(i + n - 1) % n]!, [qx, qy] = outline[(i + 1) % n]!
		const tx = qx - px, ty = qy - py, l = Math.hypot(tx, ty)
		push(x, y, z, ty / l, -tx / l, 0, 0, 1, 2)
		push(x, y, -z, ty / l, -tx / l, 0, 0, 0, 2)
	})
	for (let i = 0; i < n; i++) {
		const a = start + i * 2, b = start + ((i + 1) % n) * 2
		idx.push(a, a + 1, b, b, a + 1, b + 1)
	}
	const g = new BufferGeometry()
	g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3))
	g.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3))
	g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2))
	g.setAttribute("side", new BufferAttribute(new Float32Array(side), 1))
	g.setIndex(idx)
	g.computeBoundingSphere()
	return g
}

export type CardLight = {
	/** Towards the light, world space. Also decides where shadows fall. */
	direction: [number, number, number]
	/** Multiplied into cards; keep close to white so card colours stay true. */
	tint: string
	shadow: string
	shadowOpacity: number
}

/** Uniform objects shared by every card material. */
export type SharedUniforms = {
	uBack: { value: Texture | null }
	uLight: { value: Vector3 }
	uTint: { value: Color }
	uTime: { value: number }
}

const VERT = /* glsl */ `
attribute float side;
varying vec2 vUv; varying vec3 vN; varying vec3 vP; varying float vSide;
void main() {
	vUv = uv; vSide = side;
	vec4 p = vec4(position, 1.0); vec3 n = normal;
	#ifdef USE_INSTANCING
		p = instanceMatrix * p; n = mat3(instanceMatrix) * n;
	#endif
	vec4 w = modelMatrix * p;
	vP = w.xyz; vN = normalize(mat3(modelMatrix) * n);
	gl_Position = projectionMatrix * viewMatrix * w;
}`

// Lighting stays within a narrow bright range: a card must be readable at any angle it rests at.
const FRAG = /* glsl */ `
uniform sampler2D uFace, uBack; uniform vec3 uLight, uTint;
uniform float uDim, uGlow, uAlpha, uTime, uFlat;
varying vec2 vUv; varying vec3 vN; varying vec3 vP; varying float vSide;
void main() {
	vec3 c;
	if (vSide < 0.5) c = texture2D(uFace, vUv, -0.7).rgb;
	else if (vSide < 1.5) c = texture2D(uBack, vUv, -0.5).rgb;
	else c = mix(vec3(0.60, 0.50, 0.40), vec3(0.93, 0.87, 0.76), smoothstep(0.0, 0.9, vUv.y));
	vec3 n = normalize(vN), v = normalize(cameraPosition - vP);
	float l = max(dot(n, uLight), 0.0);
	c *= mix(uTint * (0.70 + 0.36 * l), vec3(1.0), uFlat);
	float s = pow(max(dot(n, normalize(uLight + v)), 0.0), 42.0);
	c += vec3(1.0, 0.9, 0.7) * s * 0.10 * (1.0 - uFlat);
	if (vSide < 0.5) {
		float g = dot(c, vec3(0.3, 0.59, 0.11));
		c = mix(c, mix(c, vec3(g), 0.34) * 0.56, uDim);
		vec2 q = abs((vUv - 0.5) * vec2(1.0, 1.5)) - vec2(0.5, 0.75) + 0.1;
		float d = -(length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.1);
		c = mix(c, vec3(1.0, 0.80, 0.18), (1.0 - smoothstep(0.024, 0.034, d)) * uGlow);
	}
	gl_FragColor = vec4(c, uAlpha);
	#include <colorspace_fragment>
}`

export const createCardMaterial = (shared: SharedUniforms, face: Texture | null): ShaderMaterial => new ShaderMaterial({
	vertexShader: VERT, fragmentShader: FRAG, blending: NormalBlending,
	uniforms: {
		...shared, uFace: { value: face }, uDim: { value: 0 }, uGlow: { value: 0 }, uAlpha: { value: 1 }, uFlat: { value: 0 },
	},
})

const TEX_W = 512
const TEX_H = TEX_W * CARD_RATIO

const paintTexture = (paint: (c: CanvasRenderingContext2D) => void, anisotropy: number): CanvasTexture => {
	const canvas = document.createElement("canvas")
	canvas.width = TEX_W
	canvas.height = TEX_H
	const c = canvas.getContext("2d")!
	paint(c)
	// Fill behind the transparent corners, otherwise mipmaps bleed black into the card border.
	c.globalCompositeOperation = "destination-over"
	c.fillStyle = "#fffdf6"
	c.fillRect(0, 0, TEX_W, TEX_H)
	const t = new CanvasTexture(canvas)
	t.colorSpace = SRGBColorSpace
	t.generateMipmaps = true
	t.minFilter = LinearMipmapLinearFilter
	t.magFilter = LinearFilter
	t.anisotropy = anisotropy
	return t
}

/** Two copies of a card look the same, so textures are shared by what is painted, not by card id. */
const faceKey = (card: Card): string => `${card.type}|${card.color}|${card.word ?? ""}|${card.chosenColor ?? ""}`

/** Reference counted, and keeps a few unused faces so a card that comes back does not repaint. */
export class FaceCache {
	private items = new Map<string, { tex: CanvasTexture; refs: number; used: number }>()
	private tick = 0
	/** Faces painted with and without the border live side by side, so this can change at any time. */
	goldBorder = true
	readonly back: CanvasTexture
	constructor(private anisotropy: number, private spare = 14) {
		this.back = paintTexture(c => paintCardBack(c, TEX_W, TEX_H), anisotropy)
	}
	get size(): number { return this.items.size }
	key(card: Card): string { return `${faceKey(card)}|${this.goldBorder}` }
	acquire(card: Card): CanvasTexture {
		const key = this.key(card)
		const { goldBorder } = this
		let e = this.items.get(key)
		if (!e) {
			e = { tex: paintTexture(c => paintCardFace(c, card, TEX_W, TEX_H, goldBorder), this.anisotropy), refs: 0, used: 0 }
			this.items.set(key, e)
		}
		e.refs++
		e.used = ++this.tick
		return e.tex
	}
	release(key: string): void {
		const e = this.items.get(key)
		if (e) e.refs--
		const idle = [...this.items].filter(([, i]) => i.refs <= 0).sort((a, b) => a[1].used - b[1].used)
		for (const [k, i] of idle.slice(0, Math.max(0, idle.length - this.spare))) {
			i.tex.dispose()
			this.items.delete(k)
		}
	}
	dispose(): void {
		this.back.dispose()
		for (const { tex } of this.items.values()) tex.dispose()
		this.items.clear()
	}
}

/**
 * Every shadow and glow is a rounded rectangle with a soft edge, drawn in one instanced call.
 * Premultiplied blending lets the same batch darken (shadows) and add light (glows).
 */
export class SoftQuads {
	readonly mesh: InstancedMesh
	private box: InstancedBufferAttribute
	private tone: InstancedBufferAttribute
	private add: InstancedBufferAttribute
	private n = 0
	private m = new Matrix4()
	private s = new Vector3()
	constructor(private max: number) {
		const g = new PlaneGeometry(1, 1)
		const attr = (size: number) => {
			const a = new InstancedBufferAttribute(new Float32Array(max * size), size)
			a.setUsage(DynamicDrawUsage)
			return a
		}
		this.box = attr(4)
		this.tone = attr(4)
		this.add = attr(1)
		g.setAttribute("aBox", this.box)
		g.setAttribute("aTone", this.tone)
		g.setAttribute("aAdd", this.add)
		const mat = new ShaderMaterial({
			transparent: true, depthWrite: false, side: DoubleSide,
			blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
			vertexShader: /* glsl */ `
			attribute vec4 aBox, aTone; attribute float aAdd;
			varying vec2 vP; varying vec4 vBox, vTone; varying float vAdd;
			void main() {
				vBox = aBox; vTone = aTone; vAdd = aAdd;
				vP = position.xy * (aBox.xy + 2.0 * aBox.z);
				gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(vP, 0.0, 1.0);
			}`,
			fragmentShader: /* glsl */ `
			varying vec2 vP; varying vec4 vBox, vTone; varying float vAdd;
			void main() {
				vec2 q = abs(vP) - vBox.xy * 0.5 + vBox.w;
				float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - vBox.w;
				float a = 1.0 - smoothstep(-vBox.z, vBox.z, d);
				a = a * a * vTone.a;
				gl_FragColor = vec4(vTone.rgb, 1.0);
				#include <colorspace_fragment>
				gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - vAdd));
			}`,
		})
		this.mesh = new InstancedMesh(g, mat, max)
		this.mesh.frustumCulled = false
		this.mesh.renderOrder = 5
	}
	begin(): void { this.n = 0 }
	push(pos: Vector3, quat: Quaternion, scale: number, w: number, h: number, soft: number, radius: number, color: Color, alpha: number, add = 0): void {
		if (this.n >= this.max || alpha <= 0.004) return
		const i = this.n++
		this.mesh.setMatrixAt(i, this.m.compose(pos, quat, this.s.setScalar(scale)))
		this.box.setXYZW(i, w, h, soft, radius)
		this.tone.setXYZW(i, color.r, color.g, color.b, alpha)
		this.add.setX(i, add)
	}
	end(): void {
		this.mesh.count = this.n
		this.mesh.visible = this.n > 0
		for (const a of [this.mesh.instanceMatrix, this.box, this.tone, this.add]) a.needsUpdate = true
	}
	dispose(): void {
		this.mesh.geometry.dispose()
		;(this.mesh.material as ShaderMaterial).dispose()
		this.mesh.dispose()
	}
}
