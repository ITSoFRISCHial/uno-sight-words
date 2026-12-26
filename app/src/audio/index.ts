/**
 * All sound is synthesised, so there is nothing to download or license.
 * Browsers only allow audio after a touch: the first pointer or key press unlocks it.
 */
export type SoundName =
	| "deal" | "draw" | "flip" | "throw" | "land" | "shuffle" | "skip" | "reverse"
	| "plus" | "wild" | "uno" | "win" | "turn" | "tap" | "join" | "error" | "shower"

let ctx: AudioContext | null = null
let master: GainNode | null = null
let noise: AudioBuffer | null = null
let soundOn = true
let hapticsOn = true

export const setSoundEnabled = (on: boolean): void => { soundOn = on }
export const setHapticsEnabled = (on: boolean): void => { hapticsOn = on }

const unlock = () => {
	if (!ctx) {
		ctx = new AudioContext()
		const limiter = ctx.createDynamicsCompressor()
		limiter.connect(ctx.destination)
		master = ctx.createGain()
		master.gain.value = 0.5
		master.connect(limiter)
		noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
		const data = noise.getChannelData(0)
		for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
	}
	// iOS suspends the context after a call or a locked screen, so this stays attached.
	if (ctx.state !== "running") void ctx.resume().catch(() => {})
}
if (typeof window !== "undefined") {
	for (const type of ["pointerdown", "pointerup", "keydown"]) window.addEventListener(type, unlock, { passive: true })
}

const envelope = (at: number, volume: number, attack: number, length: number): GainNode => {
	const g = ctx!.createGain()
	g.gain.setValueAtTime(0.0001, at)
	g.gain.exponentialRampToValueAtTime(volume, at + attack)
	g.gain.exponentialRampToValueAtTime(0.0001, at + length)
	g.connect(master!)
	return g
}

type Tone = { wave?: OscillatorType; to?: number; volume?: number; attack?: number }
const tone = (freq: number, delay: number, length: number, o: Tone = {}) => {
	const at = ctx!.currentTime + delay
	const osc = ctx!.createOscillator()
	osc.type = o.wave ?? "triangle"
	osc.frequency.setValueAtTime(freq, at)
	if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, at + length)
	osc.connect(envelope(at, o.volume ?? 0.3, o.attack ?? 0.008, length))
	osc.start(at)
	osc.stop(at + length + 0.02)
}

/** Filtered noise: paper, air and card snaps. */
const swish = (from: number, to: number, delay: number, length: number, volume: number, q = 1.2) => {
	const at = ctx!.currentTime + delay
	const src = ctx!.createBufferSource()
	src.buffer = noise
	const filter = ctx!.createBiquadFilter()
	filter.type = "bandpass"
	filter.Q.value = q
	filter.frequency.setValueAtTime(from, at)
	filter.frequency.exponentialRampToValueAtTime(to, at + length)
	src.connect(filter).connect(envelope(at, volume, Math.min(0.03, length / 4), length))
	src.start(at, Math.random() * 0.5, length + 0.02)
}

const notes = (freqs: number[], step: number, length: number, o?: Tone) =>
	freqs.forEach((f, i) => tone(f, i * step, length, o))

const SOUNDS: Record<SoundName, () => void> = {
	tap: () => tone(620, 0, 0.07, { volume: 0.14, to: 760 }),
	deal: () => swish(2600, 1100, 0, 0.09, 0.4),
	draw: () => swish(1200, 3000, 0, 0.14, 0.4),
	flip: () => { swish(1800, 3800, 0, 0.07, 0.3); swish(2400, 900, 0.07, 0.06, 0.4) },
	throw: () => swish(700, 2600, 0, 0.24, 0.45, 0.9),
	land: () => { swish(1500, 320, 0, 0.1, 0.7, 0.7); tone(150, 0, 0.1, { wave: "sine", to: 70, volume: 0.5 }) },
	shuffle: () => { for (let i = 0; i < 12; i++) swish(1700 + (i % 3) * 420, 1000, i * 0.045, 0.05, 0.35) },
	turn: () => notes([659, 880], 0.11, 0.3, { volume: 0.26 }),
	skip: () => { tone(420, 0, 0.16, { to: 250 }); tone(300, 0.14, 0.24, { to: 150 }) },
	reverse: () => { tone(320, 0, 0.2, { to: 760, volume: 0.22 }); tone(760, 0.2, 0.24, { to: 320, volume: 0.22 }) },
	plus: () => { notes([330, 392], 0.09, 0.16, { wave: "square", volume: 0.09 }); swish(900, 2600, 0.18, 0.2, 0.35) },
	wild: () => notes([523, 659, 784, 988, 1175], 0.06, 0.34, { wave: "sine", volume: 0.2 }),
	uno: () => { notes([784, 784, 1175], 0.13, 0.26, { volume: 0.32 }) },
	win: () => {
		notes([523, 659, 784, 1047, 784, 1047], 0.13, 0.34, { volume: 0.32 })
		for (const f of [523, 659, 784, 1047]) tone(f, 0.82, 1.3, { wave: "sine", volume: 0.16 })
	},
	join: () => notes([440, 660], 0.09, 0.2, { wave: "sine", volume: 0.26 }),
	/** Quiet, because it can come many times in a row. */
	shower: () => notes([1047, 1319, 1568], 0.05, 0.16, { wave: "sine", volume: 0.08 }),
	/** Soft on purpose: a wrong tap should not feel like a punishment. */
	error: () => notes([260, 220], 0.09, 0.13, { wave: "sine", volume: 0.24 }),
}

export const playSound = (name: SoundName): void => {
	if (!soundOn || !ctx || ctx.state !== "running" || document.hidden) return
	SOUNDS[name]()
}

const VIBRATION: Partial<Record<SoundName, number | number[]>> = {
	tap: 8, shower: 8, throw: 12, land: 22, draw: 10, turn: [18, 50, 18], skip: [30, 40, 30],
	plus: [20, 30, 20, 30, 20], wild: 30, uno: [25, 40, 60], win: [40, 60, 40, 60, 120], error: 15,
}

/** Android only in practice: iOS Safari has no vibration API, so this does nothing there. */
export const haptic = (name: SoundName): void => {
	const pattern = VIBRATION[name]
	if (hapticsOn && pattern !== undefined) navigator.vibrate?.(pattern)
}
