import {
	AVATARS, COLORS, MAX_CHAT_LENGTH, MAX_NAME_LENGTH, isShowerEmoji,
	type ClientMessage, type Color, type ThrowInfo,
} from "../shared/types.ts"

const clean = (value: unknown, max: number): string => {
	if (typeof value !== "string") return ""
	// Control and bidirectional-override characters out, runs of whitespace collapsed.
	const text = value
		.slice(0, max * 4)
		.replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/gu, " ")
		.replace(/\s+/g, " ")
		.trim()
	return [...text].slice(0, max).join("").trim()
}

export const cleanName = (value: unknown): string => clean(value, MAX_NAME_LENGTH) || "Player"
export const cleanChat = (value: unknown): string => clean(value, MAX_CHAT_LENGTH)
export const cleanAvatar = (value: unknown): string =>
	(AVATARS as readonly unknown[]).includes(value) ? (value as string) : AVATARS[0]

const cleanThrow = (value: unknown): ThrowInfo | undefined => {
	if (!value || typeof value !== "object") return undefined
	const { vx, vy, spin } = value as Record<string, unknown>
	const clamp = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? Math.max(-1, Math.min(1, n)) : 0)
	return { vx: clamp(vx), vy: clamp(vy), spin: clamp(spin) }
}

/** Returns a well-formed message, or null. Never throws. */
export const parseMessage = (raw: string): ClientMessage | null => {
	let data: unknown
	try {
		data = JSON.parse(raw)
	} catch {
		return null
	}
	if (!data || typeof data !== "object") return null
	const m = data as Record<string, unknown>
	switch (m.t) {
		case "join":
			if (typeof m.token !== "string" || !/^[\w-]{8,64}$/.test(m.token)) return null
			return { t: "join", token: m.token, name: cleanName(m.name), avatar: cleanAvatar(m.avatar) }
		case "ready":
			return typeof m.ready === "boolean" ? { t: "ready", ready: m.ready } : null
		case "gold_border":
			return typeof m.on === "boolean" ? { t: "gold_border", on: m.on } : null
		case "play": {
			const ids = m.cardIds
			if (!Array.isArray(ids) || !ids.length || ids.length > 16) return null
			if (!ids.every(id => typeof id === "string" && id.length <= 32)) return null
			const color = COLORS.includes(m.color as Color) ? (m.color as Color) : undefined
			const thrown = cleanThrow(m.throw)
			return { t: "play", cardIds: ids as string[], ...(color ? { color } : {}), ...(thrown ? { throw: thrown } : {}) }
		}
		case "chat":
			return typeof m.text === "string" ? { t: "chat", text: cleanChat(m.text) } : null
		case "shower":
			if (typeof m.to !== "string" || m.to.length > 32 || !isShowerEmoji(m.emoji)) return null
			return { t: "shower", to: m.to, emoji: m.emoji }
		case "draw":
		case "back":
		case "leave":
			return { t: m.t }
		default:
			return null
	}
}
