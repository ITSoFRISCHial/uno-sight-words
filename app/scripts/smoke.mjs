// Plays a real two-player game against a running site, including a mid-game reconnect.
// Usage: node scripts/smoke.mjs [https://uno.jeremyfrisch.org]
import { randomUUID } from "node:crypto"
import WebSocket from "ws"

const base = process.argv[2] ?? "https://uno.jeremyfrisch.org"
const COLORS = ["red", "yellow", "green", "blue"]
const deadline = Date.now() + 100_000
const check = (ok, what) => { if (!ok) { console.error("FAIL", what); process.exit(1) } console.log("ok  ", what) }
const until = async (fn, what) => {
	while (!fn()) { if (Date.now() > deadline) check(false, `timed out: ${what}`); await new Promise(r => setTimeout(r, 15)) }
}

const t0 = performance.now()
const res = await fetch(`${base}/api/rooms`, {
	method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Smoke", isPublic: false }),
})
check(res.status === 201, `room created in ${Math.round(performance.now() - t0)} ms`)
const { code } = await res.json()

class Client {
	constructor(name) { this.name = name; this.token = randomUUID(); this.errors = [] }
	async connect() {
		const started = performance.now()
		this.view = null
		this.ws = new WebSocket(`${base.replace("http", "ws")}/api/rooms/${code}/ws`, { origin: base })
		this.ws.on("message", raw => {
			const m = JSON.parse(raw.toString())
			if (m.t === "state") { this.view = m.view; this.leaked ||= m.events.some(e => e.type === "drew" && e.cards && e.playerId !== m.view.you) }
			if (m.t === "error") this.errors.push(m.code)
		})
		this.ws.on("open", () => this.send({ t: "join", token: this.token, name: this.name, avatar: "🦊" }))
		await until(() => this.view, `${this.name} joins`)
		return Math.round(performance.now() - started)
	}
	send(m) { this.ws.send(JSON.stringify(m)) }
}
const a = new Client("Ann"), b = new Client("Ben")
console.log(`      joined in ${await a.connect()} ms and ${await b.connect()} ms`)
a.send({ t: "ready", ready: true }); b.send({ t: "ready", ready: true })
await until(() => a.view.status === "playing" && b.view.status === "playing", "start")
check(a.view.hand.length === 7 && b.view.hand.length === 7, "seven cards each")

const waiting = a.view.currentPlayerId === a.view.you ? b : a
waiting.send({ t: "play", cardIds: [waiting.view.hand[0].id] })
await until(() => waiting.errors.includes("not_your_turn"), "turn check")
check(true, "playing out of turn is refused")

let moves = 0, reconnected = false
while (a.view.status === "playing") {
	if (Date.now() > deadline) check(false, "game finished in time")
	const me = [a, b].find(c => c.view.you === c.view.currentPlayerId)
	if (!me) { await new Promise(r => setTimeout(r, 5)); continue }
	if (moves === 6 && !reconnected) {
		reconnected = true
		const hand = me.view.hand.map(c => c.id).sort().join()
		me.ws.terminate()
		const ms = await me.connect()
		check(me.view.hand.map(c => c.id).sort().join() === hand, `reconnected in ${ms} ms with the same hand`)
		continue
	}
	const { version } = me.view
	const card = me.view.hand.find(c => c.playable)
	me.send(card ? { t: "play", cardIds: [card.id], color: card.color === "black" ? COLORS[moves % 4] : undefined } : { t: "draw" })
	await until(() => me.view.version > version, `move ${moves}`)
	moves++
}
await until(() => b.view.status === "ended", "end")
check(a.view.winnerId && a.view.winnerId === b.view.winnerId, `game finished after ${moves} moves; both agree on the winner`)
check(!a.leaked && !b.leaked, "nobody saw another player's cards")
a.send({ t: "leave" }); b.send({ t: "leave" })
setTimeout(() => process.exit(0), 200)
