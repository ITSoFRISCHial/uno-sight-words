// Joins a room as a simple opponent, for testing the UI alone. Usage: node scripts/partner.mjs BASE CODE [moveDelayMs]
import { randomUUID } from "node:crypto"
import WebSocket from "ws"
const [base, code, delay = "1500"] = process.argv.slice(2)
const ws = new WebSocket(`${base.replace("http", "ws")}/api/rooms/${code}/ws`, { origin: base })
const send = m => ws.readyState === 1 && ws.send(JSON.stringify(m))
let timer
ws.on("open", () => { send({ t: "join", token: randomUUID(), name: "Robo", avatar: "🐼" }) })
ws.on("message", raw => {
	const m = JSON.parse(raw.toString())
	if (m.t === "error") console.log(m.code)
	if (m.t !== "state") return
	const v = m.view
	clearTimeout(timer)
	// Readying up alone would start a solo game.
	const me = v.players.find(p => p.id === v.you)
	if (v.status === "waiting" && me && !me.ready && v.players.length > 1) send({ t: "ready", ready: true })
	if (v.status === "ended") timer = setTimeout(() => send({ t: "ready", ready: true }), 3000)
	if (v.status !== "playing" || v.currentPlayerId !== v.you) return
	const card = v.hand.find(c => c.playable)
	timer = setTimeout(() => send(card
		? { t: "play", cardIds: [card.id], color: card.color === "black" ? "green" : undefined, throw: { vx: 0.2, vy: 0.8, spin: 0.4 } }
		: { t: "draw" }), Number(delay))
})
ws.on("close", () => process.exit(0))
