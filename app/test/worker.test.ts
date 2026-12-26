/// <reference types="@cloudflare/vitest-pool-workers/types" />
import {
	abortAllDurableObjects, evictDurableObject, listDurableObjectIds, runDurableObjectAlarm,
	runInDurableObject, SELF,
} from "cloudflare:test"
import { env as rawEnv } from "cloudflare:workers"
import { afterEach, describe, expect, it } from "vitest"
import type { GameState } from "../shared/engine.ts"
import type { ClientMessage, LobbyMessage, RoomView, ServerMessage } from "../shared/types.ts"
import { SHOWER_BURST, SHOWER_EMOJIS } from "../shared/types.ts"
import type { Env } from "../worker/env.ts"

const env = rawEnv as unknown as Env
const ORIGIN = "https://uno.example"
const open: WebSocket[] = []

type Message = ServerMessage | LobbyMessage

const connect = async (path: string, origin = ORIGIN) => {
	const response = await SELF.fetch(`${ORIGIN}${path}`, { headers: { Upgrade: "websocket", Origin: origin } })
	const socket = response.webSocket
	if (!socket) throw new Error(`no socket: ${response.status}`)
	const inbox: Message[] = []
	let closed: number | null = null
	socket.addEventListener("message", event => {
		if (event.data !== "pong") inbox.push(JSON.parse(event.data as string))
	})
	socket.addEventListener("close", event => {
		closed = event.code
	})
	socket.accept()
	open.push(socket)
	return { socket, inbox, closed: () => closed }
}

const until = async <T>(read: () => T | undefined | false | null): Promise<T> => {
	for (let i = 0; i < 400; i++) {
		const value = read()
		if (value) return value
		await new Promise(resolve => setTimeout(resolve, 5))
	}
	throw new Error("timed out")
}

const client = async (code: string, token: string, name = token) => {
	const connection = await connect(`/api/rooms/${code}/ws`)
	const views = () => connection.inbox.filter(m => m.t === "state")
	const send = (message: ClientMessage | string) =>
		connection.socket.send(typeof message === "string" ? message : JSON.stringify(message))
	/** Waits for a state satisfying `test`. */
	const state = (test: (view: RoomView) => boolean = () => true) =>
		until(() => {
			const last = views().at(-1)
			return last && test(last.view) ? last.view : undefined
		})
	const error = () => until(() => connection.inbox.findLast(m => m.t === "error")?.code)
	send({ t: "join", token: `token-${token}`, name, avatar: "🐼" })
	await until(() => connection.inbox.some(m => m.t === "chat_history"))
	return { ...connection, send, state, error, views }
}

const createRoom = async (isPublic = false, name = "Ann") => {
	const response = await SELF.fetch(`${ORIGIN}/api/rooms`, {
		method: "POST",
		body: JSON.stringify({ name, isPublic }),
	})
	expect(response.status).toBe(201)
	return ((await response.json()) as { code: string }).code
}

// Loosely typed on purpose: the RPC types recurse too deeply for the compiler in the test helper.
const inside = runInDurableObject as unknown as <T>(
	stub: unknown,
	fn: (room: any, state: DurableObjectState) => T | Promise<T>,
) => Promise<T>
const stub = (code: string) => env.ROOM.getByName(code) as unknown as DurableObjectStub
const stored = (code: string) =>
	inside(stub(code), async (_room: unknown, state: DurableObjectState) => {
		return (await state.storage.get("room")) as { game: GameState } | undefined
	})
const alarmAt = (code: string) =>
	inside(stub(code), (_room: unknown, state: DurableObjectState) => state.storage.getAlarm())
/** Moves a deadline into the past instead of waiting for it, then runs the alarm. */
const expire = async (code: string, change: (data: any) => void) => {
	await inside(stub(code), async (room: any, state: DurableObjectState) => {
		const data = await room.load()
		change(data)
		await state.storage.put("room", data)
	})
	return runDurableObjectAlarm(stub(code))
}

const startGame = async (isPublic = false) => {
	const code = await createRoom(isPublic)
	const ann = await client(code, "ann-0001", "Ann")
	const bob = await client(code, "bob-0001", "Bob")
	ann.send({ t: "ready", ready: true })
	bob.send({ t: "ready", ready: true })
	await ann.state(v => v.status === "playing")
	await bob.state(v => v.status === "playing")
	return { code, ann, bob }
}

const playable = (view: RoomView) => view.hand.find(c => c.playable)!
const wildColor = (type: string) => (type === "buy-4" || type === "change-color" ? ("red" as const) : undefined)

afterEach(async () => {
	for (const socket of open.splice(0)) {
		try {
			socket.close(1000)
		} catch {}
	}
	await new Promise(resolve => setTimeout(resolve, 20))
})

describe("HTTP", () => {
	it("answers health and creates rooms with readable codes", async () => {
		expect(await (await SELF.fetch(`${ORIGIN}/api/health`)).json()).toEqual({ ok: true })
		const code = await createRoom(false, "  A very long name indeed  ")
		expect(code).toMatch(/^[BCDFGHJKMNPQRTVWXY]{4}$/)
		const summary = await (await SELF.fetch(`${ORIGIN}/api/rooms/${code.toLowerCase()}`)).json()
		expect(summary).toMatchObject({ code, title: "A very long na", status: "waiting", players: [] })
		expect((await SELF.fetch(`${ORIGIN}/api/rooms`, { method: "POST", body: "nope" })).status).toBe(400)
	})

	it("returns 404 for unknown codes without storing anything", async () => {
		for (const path of ["/api/rooms/ZZZZ", "/api/rooms/BBBB", "/api/rooms/nonsense", "/api/unknown"]) {
			expect((await SELF.fetch(ORIGIN + path)).status).toBe(404)
		}
		const upgrade = await SELF.fetch(`${ORIGIN}/api/rooms/BBBB/ws`, {
			headers: { Upgrade: "websocket", Origin: ORIGIN },
		})
		expect(upgrade.status).toBe(404)
		const keys = await inside(stub("BBBB"), async (_room: unknown, state: DurableObjectState) => ({
			stored: (await state.storage.list()).size,
			alarm: await state.storage.getAlarm(),
		}))
		expect(keys).toEqual({ stored: 0, alarm: null })
	})

	it("refuses WebSockets from other sites", async () => {
		const code = await createRoom()
		for (const origin of ["https://evil.example", "null"]) {
			await expect(connect(`/api/rooms/${code}/ws`, origin)).rejects.toThrow("403")
			await expect(connect("/api/lobby/ws", origin)).rejects.toThrow("403")
		}
		await expect(connect(`/api/rooms/${code}/ws`, "http://localhost:4310")).resolves.toBeTruthy()
	})
})

describe("playing over sockets", () => {
	it("plays turns with hidden hands, rejects bad moves and survives bad input", async () => {
		const { ann, bob } = await startGame()
		const annView = await ann.state()
		const bobView = await bob.state()
		expect(annView.hand).toHaveLength(7)
		expect(annView.currentPlayerId).toBe(annView.you)
		expect(annView.turnEndsAt! - annView.serverNow).toBeGreaterThan(29_000)
		const bobJson = JSON.stringify(bob.inbox)
		expect(annView.hand.some(c => bobJson.includes(`"${c.id}"`))).toBe(false)

		bob.send({ t: "play", cardIds: [bobView.hand[0]!.id] })
		expect(await bob.error()).toBe("not_your_turn")

		for (const junk of ["{", "null", "[]", '{"t":"play","cardIds":"x"}', '{"t":"nope"}', "x".repeat(10_000)]) {
			ann.send(junk)
		}
		expect(await ann.error()).toBe("bad_message")
		ann.send({ t: "play", cardIds: ["nope"] })
		await until(() => ann.inbox.some(m => m.t === "error" && m.code === "not_playable"))

		const card = playable(annView)
		ann.send({ t: "play", cardIds: [card.id], color: wildColor(card.type), throw: { vx: 9, vy: -9, spin: 0.5 } })
		const after = await bob.state(v => v.discard.length > 0)
		expect(after.discard[0]!.id).toBe(card.id)
		const played = bob.views().flatMap(m => m.events).find(e => e.type === "played")
		expect(played).toMatchObject({ throw: { vx: 1, vy: -1, spin: 0.5 }, auto: false })

		// Bob tries something that does not follow the pile.
		const mine = await bob.state()
		const wrong = mine.currentPlayerId === mine.you ? mine.hand.find(c => !c.playable) : undefined
		if (wrong) {
			bob.send({ t: "play", cardIds: [wrong.id] })
			await until(() => bob.inbox.some(m => m.t === "error" && m.code === "not_playable"))
		}
	})

	it("resumes the same hand after a reconnect, and the newest tab wins", async () => {
		const { code, ann, bob } = await startGame()
		const before = await bob.state()
		bob.socket.close(1000)
		await ann.state(v => v.players[1]!.status === "offline")

		const again = await client(code, "bob-0001", "Bob")
		const resumed = await again.state()
		expect(resumed.you).toBe(before.you)
		expect(resumed.hand.map(c => c.id)).toEqual(before.hand.map(c => c.id))

		const tab = await client(code, "bob-0001", "Bob")
		await until(() => again.closed() === 4001)
		await tab.state(v => v.players[1]!.status === "online")
		await new Promise(resolve => setTimeout(resolve, 50))
		expect((await stored(code))!.game.players[1]!.status).toBe("online")
		expect((await ann.state()).players).toHaveLength(2)
	})

	it("keeps state across eviction with sockets still attached, and across a restart", async () => {
		const { code, ann, bob } = await startGame()
		const before = await ann.state()
		await evictDurableObject(stub(code))
		const card = playable(before)
		ann.send({ t: "play", cardIds: [card.id], color: wildColor(card.type) })
		await bob.state(v => v.discard[0]?.id === card.id)

		const hand = (await bob.state()).hand.map(c => c.id)
		await abortAllDurableObjects()
		const again = await client(code, "bob-0001", "Bob")
		const view = await again.state()
		expect(view.hand.map(c => c.id)).toEqual(hand)
		expect(view.discard[0]!.id).toBe(card.id)
	})

	it("auto-plays on the alarm and lets an afk player say they are back", async () => {
		const { code, ann, bob } = await startGame()
		const first = await ann.state()
		expect(await alarmAt(code)).toBe(first.turnEndsAt)
		// Too early: nothing happens.
		await runDurableObjectAlarm(stub(code))
		expect((await stored(code))!.game.players[0]!.status).toBe("online")

		await expire(code, data => (data.game.turnEndsAt = Date.now() - 1))
		const view = await bob.state(v => v.discard.length > 0)
		expect(view.players[0]!.status).toBe("afk")
		expect(bob.views().flatMap(m => m.events).find(e => e.type === "played")).toMatchObject({ auto: true })
		ann.send({ t: "back" })
		await bob.state(v => v.players[0]!.status === "online")
	})

	it("pauses when nobody is connected and gives a full turn on return", async () => {
		const { code, ann, bob } = await startGame()
		ann.socket.close(1000)
		bob.socket.close(1000)
		await until(() => ann.closed() !== null && bob.closed() !== null)
		await new Promise(resolve => setTimeout(resolve, 100))
		const paused = (await stored(code))!.game
		expect(paused.turnEndsAt).toBeNull()
		expect(paused.players.map(p => p.status)).toEqual(["offline", "offline"])
		expect((await alarmAt(code))! - Date.now()).toBeGreaterThan(23 * 3600_000)

		const again = await client(code, "bob-0001", "Bob")
		const view = await again.state()
		expect(view.turnEndsAt! - view.serverNow).toBeGreaterThan(29_000)
		expect(await alarmAt(code)).toBe(view.turnEndsAt)
	})

	it("seats watchers for the next game and ignores offline players for the rematch", async () => {
		const { code, ann, bob } = await startGame()
		const cat = await client(code, "cat-0001", "Cat")
		const watching = await cat.state()
		expect(watching).toMatchObject({ you: null, hand: [] })
		cat.send({ t: "draw" })
		expect(await cat.error()).toBe("not_in_game")

		bob.socket.close(1000)
		await ann.state(v => v.players[1]!.status === "offline")
		// Leave Ann one card that fits.
		await inside(stub(code), async (room: any) => {
			const data = await room.load()
			data.game.players[0].hand = [{ id: "last-card", type: "change-color", color: "black" }]
		})
		ann.send({ t: "play", cardIds: ["last-card"], color: "blue" })
		const ended = await cat.state(v => v.status === "ended")
		expect(ended.you).not.toBeNull()
		expect(ended.players).toHaveLength(3)
		ann.send({ t: "ready", ready: true })
		cat.send({ t: "ready", ready: true })
		const rematch = await cat.state(v => v.status === "playing")
		expect(rematch.players.map(p => p.name)).toEqual(["Ann", "Cat"])
	})

	it("lets a friend interrupt practice, but not the practising player's own reconnect", async () => {
		const code = await createRoom()
		const ann = await client(code, "ann-0009", "Ann")
		ann.send({ t: "ready", ready: true })
		await ann.state(v => v.status === "playing")
		const back = await client(code, "ann-0009", "Ann")
		expect(await back.state()).toMatchObject({ status: "playing", players: [{ name: "Ann" }] })

		const bob = await client(code, "bob-0009", "Bob")
		expect((await bob.state()).you).not.toBeNull()
		const lobby = await back.state(v => v.status === "waiting")
		expect(lobby.players).toMatchObject([{ name: "Ann", ready: false }, { name: "Bob", ready: false }])
		back.send({ t: "ready", ready: true })
		bob.send({ t: "ready", ready: true })
		expect((await bob.state(v => v.status === "playing")).hand).toHaveLength(7)
		// Now it is a real game, so a third person watches.
		const cat = await client(code, "cat-0009", "Cat")
		expect(await cat.state()).toMatchObject({ status: "playing", you: null })
	})

	it("sanitises names, limits chat and keeps history", async () => {
		const code = await createRoom()
		const ann = await client(code, "ann-0002", "  <b>\u202e\nAnnabelle  Longname ")
		expect((await ann.state()).players[0]!.name).toBe("<b> Annabelle")
		for (let i = 0; i < 8; i++) ann.send({ t: "chat", text: `hi ${i}` })
		expect(await ann.error()).toBe("rate_limited")
		const again = await client(code, "ann-0002")
		const history = again.inbox.find(m => m.t === "chat_history")!
		expect(history.t === "chat_history" && history.messages.length).toBeGreaterThanOrEqual(5)
	})

	it("keeps a dropped seat while waiting, and frees it on leave", async () => {
		const code = await createRoom()
		const ann = await client(code, "ann-0003")
		const bob = await client(code, "bob-0003")
		bob.socket.close(1000)
		await ann.state(v => v.players[1]?.status === "offline")
		const back = await client(code, "bob-0003")
		await ann.state(v => v.players[1]?.status === "online")
		back.send({ t: "leave" })
		await ann.state(v => v.players.length === 1)
	})
})

describe("lobby and cleanup", () => {
	const listed = async () => {
		const lobby = await connect("/api/lobby/ws")
		const rooms = () => {
			const last = lobby.inbox.at(-1)
			return last?.t === "rooms" ? last.rooms : undefined
		}
		await until(rooms)
		return { rooms }
	}

	it("lists public rooms with someone in them and never private ones", async () => {
		const lobby = await listed()
		const secret = await createRoom(false)
		const shared = await createRoom(true)
		await client(secret, "ann-0004")
		const bob = await client(shared, "bob-0004", "Bob")
		const entry = await until(() => lobby.rooms()?.find(r => r.code === shared))
		expect(entry).toMatchObject({ status: "waiting", players: [{ name: "Bob" }] })
		expect(lobby.rooms()!.some(r => r.code === secret)).toBe(false)
		// A waiting room still has a far-off wake-up for cleanup.
		expect((await alarmAt(shared))! - Date.now()).toBeGreaterThan(11 * 3600_000)
		bob.send({ t: "ready", ready: true })
		await until(() => lobby.rooms()?.find(r => r.code === shared)?.status === "playing")
		bob.socket.close(1000)
		await until(() => !lobby.rooms()!.some(r => r.code === shared))
	})

	it("deletes rooms that never started after an hour, started ones after a day", async () => {
		const unused = await createRoom()
		const hour = 3600_000
		await expire(unused, data => (data.idleSince = Date.now() - hour - 1))
		expect((await SELF.fetch(`${ORIGIN}/api/rooms/${unused}`)).status).toBe(404)

		const { code, ann, bob } = await startGame()
		ann.socket.close(1000)
		bob.socket.close(1000)
		await new Promise(resolve => setTimeout(resolve, 100))
		await expire(code, data => (data.idleSince = Date.now() - 2 * hour))
		expect((await SELF.fetch(`${ORIGIN}/api/rooms/${code}`)).status).toBe(200)
		await expire(code, data => (data.idleSince = Date.now() - 25 * hour))
		expect((await SELF.fetch(`${ORIGIN}/api/rooms/${code}`)).status).toBe(404)
		expect(await stored(code)).toBeUndefined()
		expect((await listDurableObjectIds(env.ROOM)).length).toBeGreaterThan(0)
	})
})

describe("gold border", () => {
	it("is on by default, and anyone can switch it for everyone, out of turn and while watching", async () => {
		const { code, ann, bob } = await startGame()
		const watcher = await client(code, "cat-0001", "Cat")
		const all = [ann, bob, watcher]
		for (const c of all) expect((await c.state()).goldBorder).toBe(true)
		const { hand, currentPlayerId, turnEndsAt } = await ann.state()

		const waiting = currentPlayerId === (await ann.state()).you ? bob : ann
		waiting.send({ t: "gold_border", on: false })
		for (const c of all) await c.state(v => !v.goldBorder)
		expect(await ann.state()).toMatchObject({ hand, currentPlayerId, turnEndsAt })

		watcher.send({ t: "gold_border", on: true })
		for (const c of all) await c.state(v => v.goldBorder)

		bob.send({ t: "gold_border", on: false })
		await bob.state(v => !v.goldBorder)
		const late = await client(code, "dan-0001", "Dan")
		expect((await late.state()).goldBorder).toBe(false)
	})

	it("is on in rooms stored before the setting existed, and rejects anything but true or false", async () => {
		const { code, ann } = await startGame()
		expect((await stored(code))!.game).not.toHaveProperty("goldBorder")
		ann.send('{"t":"gold_border","on":"no"}')
		expect(await ann.error()).toBe("bad_message")
		expect((await ann.state()).goldBorder).toBe(true)
	})
})

describe("emoji showers", () => {
	const [HEART] = SHOWER_EMOJIS
	type Client = Awaited<ReturnType<typeof client>>
	const showers = (c: Client) => c.inbox.filter(m => m.t === "shower")
	/** Everything a client sent before this has been handled once the chat message is back. */
	const settled = async (c: Client, text: string) => {
		c.send({ t: "chat", text })
		await until(() => c.inbox.some(m => m.t === "chat" && m.message.text === text))
	}

	it("start with the red heart, variation selector included", () => {
		expect([...HEART].map(c => c.codePointAt(0))).toEqual([0x2764, 0xfe0f])
		expect(SHOWER_EMOJIS).toContain("🎉")
		expect(SHOWER_EMOJIS).toContain("💩")
	})

	it("reach everyone else, out of turn too, and change nothing", async () => {
		const { code, ann, bob } = await startGame()
		const watcher = await client(code, "cat-0001", "Cat")
		const a = (await ann.state()).you!, b = (await bob.state()).you!
		const facts = async () => [await stored(code), await alarmAt(code), ann.views().length, bob.views().length]
		const before = structuredClone(await facts())
		bob.send({ t: "shower", to: a, emoji: HEART })
		bob.send({ t: "shower", to: a, emoji: "💩" })
		await until(() => showers(ann).length === 2 && showers(watcher).length === 2)
		expect(showers(ann)).toEqual([HEART, "💩"].map(emoji => ({ t: "shower", from: b, to: a, emoji })))
		expect(showers(watcher)).toEqual(showers(ann))
		await settled(bob, "done")
		expect(showers(bob)).toEqual([])
		expect(await facts()).toEqual(before)

		// Not replayed to somebody who comes back.
		const again = await client(code, "ann-0001", "Ann")
		await settled(again, "back")
		expect(showers(again)).toEqual([])
	})

	it("need a listed emoji, another seated player as target and a seated sender", async () => {
		const { code, ann, bob } = await startGame()
		const watcher = await client(code, "cat-0001", "Cat")
		const a = (await ann.state()).you!, b = (await bob.state()).you!
		ann.send({ t: "shower", to: a, emoji: "🎉" })
		ann.send({ t: "shower", to: "nobody", emoji: "🎉" })
		await settled(ann, "one")
		expect(ann.inbox.some(m => m.t === "error")).toBe(false)
		// The bare heart without its selector is not on the list either.
		const bad = [{ to: b, emoji: "💣" }, { to: b, emoji: "\u2764" }, { to: b }, { to: 7, emoji: "🎉" }, { emoji: "🎉" }]
		for (const fields of bad) ann.send(JSON.stringify({ t: "shower", ...fields }))
		await settled(ann, "two")
		expect(ann.inbox.filter(m => m.t === "error" && m.code === "bad_message")).toHaveLength(bad.length)
		watcher.send({ t: "shower", to: b, emoji: "🎉" })
		expect(await watcher.error()).toBe("not_in_game")
		expect([...showers(ann), ...showers(bob), ...showers(watcher)]).toEqual([])
	})

	it("are limited per sender, silently", async () => {
		const { ann, bob } = await startGame()
		const a = (await ann.state()).you!, b = (await bob.state()).you!
		for (let i = 0; i < 20; i++) ann.send({ t: "shower", to: b, emoji: "⭐" })
		await settled(ann, "done")
		await until(() => bob.inbox.some(m => m.t === "chat"))
		expect(showers(bob).length).toBeGreaterThanOrEqual(SHOWER_BURST)
		expect(showers(bob).length).toBeLessThan(SHOWER_BURST + 4)
		expect(ann.inbox.some(m => m.t === "error")).toBe(false)
		bob.send({ t: "shower", to: a, emoji: "⭐" })
		await until(() => showers(ann).length === 1)
	})
})
