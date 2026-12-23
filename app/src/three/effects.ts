import {
	AdditiveBlending, CanvasTexture, Color, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh,
	MeshBasicMaterial, PlaneGeometry, Quaternion, ShaderMaterial, SRGBColorSpace, Vector2, Vector3,
} from "three"

type P = {
	pos: Vector3; vel: Vector3; life: number; max: number; size: number; color: Color; shape: number
	rot: number; spin: number; flip: number; flipV: number; gravity: number; drag: number
}
/** 0 soft dot, 1 star, 2 paper strip. */
export type Shape = 0 | 1 | 2

/** Billboard particles on the CPU, one draw call. */
export class Particles {
	readonly mesh: InstancedMesh
	private items: P[] = []
	private tone: InstancedBufferAttribute
	private shape: InstancedBufferAttribute
	private m = new Matrix4()
	private q = new Quaternion()
	private r = new Quaternion()
	private s = new Vector3()
	constructor(private max = 260) {
		const g = new PlaneGeometry(1, 1)
		this.tone = new InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute
		this.shape = new InstancedBufferAttribute(new Float32Array(max), 1).setUsage(DynamicDrawUsage) as InstancedBufferAttribute
		g.setAttribute("aTone", this.tone)
		g.setAttribute("aShape", this.shape)
		this.mesh = new InstancedMesh(g, new ShaderMaterial({
			transparent: true, depthWrite: false, side: DoubleSide,
			vertexShader: /* glsl */ `
			attribute vec4 aTone; attribute float aShape; varying vec4 vT; varying float vS; varying vec2 vP;
			void main() { vT = aTone; vS = aShape; vP = position.xy * 2.0; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
			fragmentShader: /* glsl */ `
			varying vec4 vT; varying float vS; varying vec2 vP;
			void main() {
				float a;
				if (vS < 0.5) { a = 1.0 - smoothstep(0.0, 1.0, length(vP)); }
				else if (vS < 1.5) {
					float t = atan(vP.x, vP.y), k = 6.2831853 / 5.0;
					float r = length(vP) * cos(abs(mod(t + k * 0.5, k) - k * 0.5) - 0.0) + length(vP) * abs(sin(mod(t + k * 0.5, k) - k * 0.5)) * 1.1;
					a = 1.0 - smoothstep(0.62, 0.72, r);
				} else { a = step(abs(vP.x), 0.55); }
				gl_FragColor = vec4(vT.rgb, vT.a * a);
				#include <colorspace_fragment>
			}`,
		}), max)
		this.mesh.frustumCulled = false
		this.mesh.renderOrder = 30
		this.mesh.count = 0
	}
	get active(): boolean { return this.items.length > 0 }
	add(p: Partial<P> & { pos: Vector3; vel: Vector3; color: Color; size: number; max: number }): void {
		if (this.items.length >= this.max) return
		this.items.push({ life: 0, shape: 0, rot: Math.random() * 6, spin: 0, flip: 0, flipV: 0, gravity: 0, drag: 1.5, ...p })
	}
	burst(at: Vector3, colors: Color[], n: number, power: number, shape: Shape, size: number): void {
		for (let i = 0; i < n; i++) {
			const a = Math.random() * Math.PI * 2, up = 0.35 + Math.random() * 0.9, v = power * (0.5 + Math.random() * 0.7)
			this.add({
				pos: at.clone(), vel: new Vector3(Math.cos(a) * v, up * power, Math.sin(a) * v), color: colors[i % colors.length]!,
				size: size * (0.6 + Math.random() * 0.8), max: 0.7 + Math.random() * 0.6, shape, spin: (Math.random() - 0.5) * 8, gravity: 4.5, drag: 1.8,
			})
		}
	}
	update(dt: number, cam: Quaternion): void {
		this.items = this.items.filter(p => (p.life += dt) < p.max)
		this.items.forEach((p, i) => {
			const k = Math.exp(-p.drag * dt)
			p.vel.multiplyScalar(k)
			p.vel.y -= p.gravity * dt
			p.pos.addScaledVector(p.vel, dt)
			p.rot += p.spin * dt
			p.flip += p.flipV * dt
			const u = p.life / p.max
			const fade = Math.min(1, u * 12) * (1 - Math.max(0, (u - 0.65) / 0.35))
			this.q.copy(cam).multiply(this.r.setFromAxisAngle(Z, p.rot))
			this.s.set(p.size, p.size * (p.flipV ? Math.max(0.12, Math.abs(Math.cos(p.flip))) : 1), 1)
			this.mesh.setMatrixAt(i, this.m.compose(p.pos, this.q, this.s))
			const l = p.flipV ? 0.72 + 0.28 * Math.abs(Math.cos(p.flip)) : 1
			this.tone.setXYZW(i, p.color.r * l, p.color.g * l, p.color.b * l, fade)
			this.shape.setX(i, p.shape)
		})
		this.mesh.count = this.items.length
		this.mesh.visible = this.mesh.count > 0
		this.mesh.instanceMatrix.needsUpdate = this.tone.needsUpdate = this.shape.needsUpdate = true
	}
	clear(): void { this.items = []; this.mesh.count = 0 }
	dispose(): void {
		this.mesh.geometry.dispose()
		;(this.mesh.material as ShaderMaterial).dispose()
		this.mesh.dispose()
	}
}
const Z = new Vector3(0, 0, 1)

const RING_VERT = /* glsl */ `varying vec2 vP; void main() { vP = position.xy * 2.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`

const flatRing = (frag: string, uniforms: Record<string, { value: unknown }>, additive = false): Mesh<PlaneGeometry, ShaderMaterial> => {
	const m = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
		transparent: true, depthWrite: false, vertexShader: RING_VERT, uniforms, fragmentShader: frag,
		...(additive ? { blending: AdditiveBlending } : {}),
	}))
	m.rotation.x = -Math.PI / 2
	m.renderOrder = 3
	return m
}

/** Half axes of the band, in world units. The world's landing surface should leave it uncluttered. */
export const RING = { rx: 1.854, rz: 1.279, half: 0.115 }

/** Band of arrows round the deck and pile: shows the colour in force and which way play is going. */
export const createDirectionRing = () => {
	const m = flatRing(/* glsl */ `
	uniform vec3 uColor; uniform vec2 uAB; uniform float uPhase, uDir, uAlpha, uFlash, uHalf; varying vec2 vP;
	void main() {
		vec2 p = vP * (uAB + 0.2), k = p / uAB;
		float l = length(k), d = l * (l - 1.0) / length(k / uAB), band = d / uHalf;
		float t = atan(k.y, k.x) * uDir;
		float aa = fwidth(band);
		float inside = 1.0 - smoothstep(1.0 - aa, 1.0, abs(band));
		float c = fract((t / 6.2831853) * 26.0 + abs(band) * 0.34 - uPhase);
		float chev = smoothstep(0.10, 0.16, c) * (1.0 - smoothstep(0.50, 0.56, c)) * (1.0 - smoothstep(0.66, 0.78, abs(band)));
		vec3 col = mix(uColor * (0.62 + 0.5 * uFlash), mix(uColor, vec3(1.0), 0.55 + 0.4 * uFlash), chev);
		float halo = (1.0 - smoothstep(1.0, 1.0 + 0.085 / uHalf, abs(band))) * 0.35;
		gl_FragColor = vec4(col, max(inside * 0.96, halo * (0.5 + uFlash)) * uAlpha);
		#include <colorspace_fragment>
	}`, {
		uColor: { value: new Color("#caa46a") }, uAB: { value: new Vector2(RING.rx, RING.rz) }, uHalf: { value: RING.half },
		uPhase: { value: 0 }, uDir: { value: 1 }, uAlpha: { value: 0 }, uFlash: { value: 0 },
	})
	m.scale.set((RING.rx + 0.2) * 2, (RING.rz + 0.2) * 2, 1)
	return m
}

/** Expanding ring for landings and colour bursts. */
export const createShockRing = () => flatRing(/* glsl */ `
	uniform vec3 uColor; uniform float uT; varying vec2 vP;
	void main() {
		float r = length(vP), w = mix(0.30, 0.05, uT), at = mix(0.2, 0.93, 1.0 - pow(1.0 - uT, 2.5));
		float a = (1.0 - smoothstep(0.0, w, abs(r - at))) * (1.0 - uT) * step(r, 1.0) * 0.75;
		gl_FragColor = vec4(uColor, a);
		#include <colorspace_fragment>
	}`, { uColor: { value: new Color() }, uT: { value: 1 } })

/** Comet sweeping round the whole table when the direction flips. */
export const createSweep = () => flatRing(/* glsl */ `
	uniform vec3 uColor; uniform float uT, uDir; varying vec2 vP;
	void main() {
		float r = length(vP), t = atan(vP.y, vP.x) * uDir;
		float head = uT * 9.6, d = mod(head - t - 1.5708, 6.2831853);
		float b = (r - 0.86) / 0.05;
		float tail = exp(-d * 1.2) * step(d, head) * exp(-b * b);
		// Round head: distance measured both ways round the ring.
		float n = min(d, 6.2831853 - d) * 0.86 / 0.05;
		float ball = exp(-(n * n + b * b) * 0.45);
		gl_FragColor = vec4(mix(uColor, vec3(1.0, 0.98, 0.88), ball), min(1.0, tail + ball) * (1.0 - smoothstep(0.75, 1.0, uT)));
		#include <colorspace_fragment>
	}`, { uColor: { value: new Color("#ffcf5a") }, uT: { value: 1 }, uDir: { value: 1 } })

/** "Skip" sign that stamps itself over a seat. */
export const createSkipSign = (): Mesh<PlaneGeometry, MeshBasicMaterial> => {
	const c = document.createElement("canvas")
	c.width = c.height = 256
	const g = c.getContext("2d")!
	const sign = (w: number, color: string) => {
		g.strokeStyle = color
		g.lineWidth = w
		g.lineCap = "round"
		g.beginPath()
		g.arc(128, 128, 88, 0, Math.PI * 2)
		g.moveTo(68, 188)
		g.lineTo(188, 68)
		g.stroke()
	}
	sign(54, "#fffdf6")
	sign(32, "#d92b35")
	const t = new CanvasTexture(c)
	t.colorSpace = SRGBColorSpace
	const m = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false }))
	m.renderOrder = 31
	m.visible = false
	return m
}

export const disposeGroup = (g: Group): void => {
	g.traverse(o => {
		if (!(o instanceof Mesh)) return
		o.geometry.dispose()
		for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
			if ("map" in m && m.map instanceof CanvasTexture) m.map.dispose()
			m.dispose()
		}
		if (o instanceof InstancedMesh) o.dispose()
	})
}
