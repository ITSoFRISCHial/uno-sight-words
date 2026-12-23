/** Routes only; see the HTTP comment in shared/types.ts. Static files never reach this code. */
import { CODE_ALPHABET, CODE_LENGTH } from "../shared/types.ts"
import type { Env } from "./env.ts"
import { cleanName } from "./sanitize.ts"

export { Lobby } from "./lobby.ts"
export { Room } from "./room.ts"

const CODE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`)

const json = (body: unknown, status = 200) =>
	Response.json(body, { status, headers: { "Cache-Control": "no-store" } })
const notFound = () => json({ error: "room_not_found" }, 404)

export const makeCode = (): string => {
	// Rejection sampling keeps every letter equally likely.
	const limit = 256 - (256 % CODE_ALPHABET.length)
	let code = ""
	while (code.length < CODE_LENGTH) {
		for (const byte of crypto.getRandomValues(new Uint8Array(8))) {
			if (byte < limit && code.length < CODE_LENGTH) code += CODE_ALPHABET[byte % CODE_ALPHABET.length]
		}
	}
	return code
}

/** Browsers always send Origin on WebSocket upgrades; only our own pages (or localhost) may connect. */
const allowedOrigin = (request: Request, url: URL): boolean => {
	const origin = request.headers.get("Origin")
	if (!origin) return false
	try {
		const { host, hostname } = new URL(origin)
		return host === url.host || hostname === "localhost" || hostname === "127.0.0.1"
	} catch {
		return false
	}
}

const createRoom = async (request: Request, env: Env): Promise<Response> => {
	const key = request.headers.get("CF-Connecting-IP") ?? "local"
	if (env.CREATE_LIMIT && !(await env.CREATE_LIMIT.limit({ key })).success) {
		return json({ error: "rate_limited" }, 429)
	}
	let body: { name?: unknown; isPublic?: unknown }
	try {
		const text = await request.text()
		if (text.length > 1024) return json({ error: "bad_message" }, 413)
		body = JSON.parse(text)
		if (!body || typeof body !== "object") throw new Error()
	} catch {
		return json({ error: "bad_message" }, 400)
	}
	const title = cleanName(body.name)
	const isPublic = body.isPublic === true
	for (let attempt = 0; attempt < 8; attempt++) {
		const code = makeCode()
		if (await env.ROOM.getByName(code).create({ code, title, isPublic })) return json({ code }, 201)
	}
	return json({ error: "no_free_code" }, 503)
}

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const url = new URL(request.url)
		const path = url.pathname
		if (!path.startsWith("/api/")) {
			return env.ASSETS ? env.ASSETS.fetch(request) : new Response("Not found", { status: 404 })
		}
		if (path === "/api/health") return json({ ok: true })
		if (path === "/api/rooms" && request.method === "POST") return createRoom(request, env)
		if (request.method !== "GET") return json({ error: "not_found" }, 404)

		const upgrade = request.headers.get("Upgrade")?.toLowerCase() === "websocket"
		if (path === "/api/lobby/ws") {
			if (!upgrade) return json({ error: "expected_websocket" }, 426)
			if (!allowedOrigin(request, url)) return json({ error: "bad_origin" }, 403)
			return env.LOBBY.getByName("main").fetch(request)
		}

		const match = path.match(/^\/api\/rooms\/([^/]+)(\/ws)?$/)
		if (!match) return json({ error: "not_found" }, 404)
		const code = match[1]!.toUpperCase()
		if (!CODE.test(code)) return notFound()
		if (match[2]) {
			if (!upgrade) return json({ error: "expected_websocket" }, 426)
			if (!allowedOrigin(request, url)) return json({ error: "bad_origin" }, 403)
			return env.ROOM.getByName(code).fetch(request)
		}
		const summary = await env.ROOM.getByName(code).summary()
		return summary ? json(summary) : notFound()
	},
} satisfies ExportedHandler<Env>
