/**
 * With ?manual=1 time only moves when `await step(ms)` is called, so any moment of an
 * animation can be inspected, even in a background tab where the browser stops frames.
 */
const manual = new URLSearchParams(location.search).has("manual")
let now = performance.now()
let next = 1
let frames = new Map<number, FrameRequestCallback>()
const realTimeout = window.setTimeout.bind(window)
if (manual) {
	window.requestAnimationFrame = f => { frames.set(++next, f); return next }
	window.cancelAnimationFrame = id => { frames.delete(id) }
	performance.now = () => now
}
let waits: { at: number; fn: () => void }[] = []
export const later = (fn: () => void, ms: number): void => {
	if (manual) waits.push({ at: now + ms, fn }); else realTimeout(fn, ms)
}
/** Lets React commit; message channels are not throttled in the background. */
const settle = () => new Promise<void>(done => { const c = new MessageChannel(); let n = 4; c.port1.onmessage = () => (n-- ? c.port2.postMessage(0) : done()); c.port2.postMessage(0) })

export const step = async (ms: number, dt = 1000 / 60): Promise<void> => {
	const end = now + ms
	await settle()
	while (now < end) {
		now += dt
		const due = waits.filter(w => w.at <= now)
		waits = waits.filter(w => w.at > now)
		for (const w of due) w.fn()
		if (due.length) await settle()
		const run = frames
		frames = new Map()
		for (const f of run.values()) f(now)
		if (due.length) await settle()
	}
	await settle()
}
