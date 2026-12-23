// Leaves a mid-game room empty, then measures how fast it comes back with the same hand.
// Usage: node scripts/idle.mjs [minutes=25] [base]
import { randomUUID } from "node:crypto"
import WebSocket from "ws"
const minutes = Number(process.argv[2] ?? 25), base = process.argv[3] ?? "https://uno.jeremyfrisch.org"
const ms = t => Math.round(performance.now() - t)
const { code } = await (await fetch(`${base}/api/rooms`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Idle", isPublic: false }) })).json()
const tokens = [randomUUID(), randomUUID()]
const join = (token, name) => new Promise((resolve, reject) => {
	const c = { ws: new WebSocket(`${base.replace("http", "ws")}/api/rooms/${code}/ws`, { origin: base }) }
	c.ws.on("error", reject)
	c.ws.on("open", () => c.ws.send(JSON.stringify({ t: "join", token, name, avatar: "🦊" })))
	c.ws.on("message", raw => { const m = JSON.parse(raw.toString()); if (m.t === "state") { c.view = m.view; resolve(c) } })
})
const wait = t => new Promise(r => setTimeout(r, t))
const hand = c => c.view.hand.map(x => x.id).sort().join()
const [a, b] = [await join(tokens[0], "Ann"), await join(tokens[1], "Ben")]
for (const c of [a, b]) c.ws.send(JSON.stringify({ t: "ready", ready: true }))
await wait(1500)
const before = [hand(a), hand(b)], round = a.view.currentPlayerId
a.ws.close(); b.ws.close()
await wait(minutes * 60_000)
let t = performance.now()
const page = await fetch(`${base}/?idle`); await page.text()
console.log(`after ${minutes} min idle: page ${page.status} in ${ms(t)} ms`)
t = performance.now()
const a2 = await join(tokens[0], "Ann")
console.log(`rejoined room ${code} in ${ms(t)} ms; same hand: ${hand(a2) === before[0]}; game still ${a2.view.status}; same turn: ${a2.view.currentPlayerId === round}; seconds on the clock: ${Math.round((a2.view.turnEndsAt - a2.view.serverNow) / 1000)}`)
const b2 = await join(tokens[1], "Ben")
console.log(`second player same hand: ${hand(b2) === before[1]}`)
process.exit(0)
