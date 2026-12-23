/**
 * The single list of open public rooms. Rooms push changes over RPC; browsers listen on
 * hibernating sockets. No polling and no alarms: stale entries are dropped when the list is read.
 */
import { DurableObject } from "cloudflare:workers"
import type { LobbyMessage, RoomSummary } from "../shared/types.ts"
import type { Env } from "./env.ts"

/** Entries that have not changed for this long are assumed to be left over from a lost update. */
const STALE_MS = 6 * 60 * 60 * 1000
const MAX_LISTED = 50
const MAX_SOCKETS = 500

type Entry = { room: RoomSummary; updatedAt: number }

export class Lobby extends DurableObject<Env> {
	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env)
		ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"))
	}

	async upsert(room: RoomSummary): Promise<void> {
		if (room.status === "ended") return this.remove(room.code)
		await this.ctx.storage.put<Entry>(`room:${room.code}`, { room, updatedAt: Date.now() })
		await this.broadcast()
	}

	async remove(code: string): Promise<void> {
		if (await this.ctx.storage.delete(`room:${code}`)) await this.broadcast()
	}

	async fetch(request: Request): Promise<Response> {
		if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
			return new Response("Expected a WebSocket", { status: 426 })
		}
		if (this.ctx.getWebSockets().length >= MAX_SOCKETS) return new Response("Lobby is busy", { status: 503 })
		const pair = new WebSocketPair()
		this.ctx.acceptWebSocket(pair[1])
		pair[1].send(await this.message())
		return new Response(null, { status: 101, webSocket: pair[0] })
	}

	// Browsers only listen.
	async webSocketMessage(): Promise<void> {}

	async webSocketClose(ws: WebSocket): Promise<void> {
		try {
			ws.close(1000, "bye")
		} catch {
			// Already closed.
		}
	}

	async webSocketError(): Promise<void> {}

	private async rooms(): Promise<RoomSummary[]> {
		const entries = await this.ctx.storage.list<Entry>({ prefix: "room:" })
		const stale: string[] = []
		const rooms: RoomSummary[] = []
		for (const [key, entry] of entries) {
			if (Date.now() - entry.updatedAt > STALE_MS) stale.push(key)
			else rooms.push(entry.room)
		}
		if (stale.length) await this.ctx.storage.delete(stale.slice(0, 128))
		return rooms.sort((a, b) => b.createdAt - a.createdAt).slice(0, MAX_LISTED)
	}

	private async message(): Promise<string> {
		return JSON.stringify({ t: "rooms", rooms: await this.rooms() } satisfies LobbyMessage)
	}

	private async broadcast(): Promise<void> {
		const sockets = this.ctx.getWebSockets()
		if (!sockets.length) return
		const message = await this.message()
		for (const ws of sockets) {
			try {
				ws.send(message)
			} catch {
				// Closing.
			}
		}
	}
}
