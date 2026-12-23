/** A WebSocket that stays connected: backoff with jitter, instant retry on wake, ping/pong liveness. */
export type Link = {
	/** False when the socket isn't open; the message is dropped, never queued. */
	send: (data: string) => boolean
	close: () => void
}

export type LinkHandlers = {
	onOpen: (send: (data: string) => void) => void
	onMessage: (data: string) => void
	/** Lost; a retry is already scheduled. `failures` counts attempts since the last open. */
	onDown: (failures: number, closeCode?: number) => void
	/** Another tab took this seat: stay closed until the player asks for it back. */
	onReplaced?: () => void
}

const PING_EVERY = 25_000
const PONG_WITHIN = 10_000
/** The room closes the older of two tabs with this code. */
const CLOSE_REPLACED = 4001

export const wsUrl = (path: string): string =>
	`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${path}`

export const openLink = (url: string, handlers: LinkHandlers): Link => {
	let ws: WebSocket | null = null
	let closed = false
	let attempt = 0
	let retry: ReturnType<typeof setTimeout> | undefined
	let pinger: ReturnType<typeof setInterval> | undefined
	let deadline: ReturnType<typeof setTimeout> | undefined

	const stopTimers = () => {
		clearInterval(pinger)
		clearTimeout(deadline)
		clearTimeout(retry)
		deadline = undefined
	}

	const forget = () => {
		if (!ws) return
		ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null
		ws.close()
		ws = null
		stopTimers()
	}

	const drop = (closeCode?: number) => {
		if (!ws) return
		forget()
		if (closed) return
		handlers.onDown(attempt + 1, closeCode)
		const delay = Math.min(10_000, 400 * 2 ** attempt++) * (0.5 + Math.random() / 2)
		retry = setTimeout(connect, delay)
	}

	const ping = () => {
		if (ws?.readyState !== WebSocket.OPEN) return
		ws.send("ping")
		deadline ??= setTimeout(() => drop(), PONG_WITHIN)
	}

	function connect() {
		if (closed) return
		forget()
		stopTimers()
		const socket = new WebSocket(url)
		ws = socket
		// A connection attempt that hangs counts as dead too.
		deadline = setTimeout(() => drop(), PONG_WITHIN)
		socket.onopen = () => {
			attempt = 0
			clearTimeout(deadline)
			deadline = undefined
			pinger = setInterval(ping, PING_EVERY)
			handlers.onOpen(data => socket.send(data))
		}
		socket.onmessage = e => {
			clearTimeout(deadline)
			deadline = undefined
			if (e.data !== "pong") handlers.onMessage(String(e.data))
		}
		socket.onerror = () => drop()
		socket.onclose = e => {
			if (e.code !== CLOSE_REPLACED) return drop(e.code)
			closed = true
			forget()
			handlers.onReplaced?.()
		}
	}

	const wake = () => {
		if (closed || document.visibilityState === "hidden") return
		attempt = 0
		if (ws?.readyState === WebSocket.OPEN) ping()
		else if (ws?.readyState !== WebSocket.CONNECTING) connect()
	}
	// Say so at once when the device loses its network, not after a missed ping.
	const lose = () => drop()
	addEventListener("offline", lose)
	document.addEventListener("visibilitychange", wake)
	addEventListener("online", wake)
	addEventListener("pageshow", wake)
	connect()

	return {
		send: data => {
			if (ws?.readyState !== WebSocket.OPEN) return false
			ws.send(data)
			return true
		},
		close: () => {
			closed = true
			stopTimers()
			removeEventListener("offline", lose)
			document.removeEventListener("visibilitychange", wake)
			removeEventListener("online", wake)
			removeEventListener("pageshow", wake)
			ws?.close(1000)
			ws = null
		},
	}
}
