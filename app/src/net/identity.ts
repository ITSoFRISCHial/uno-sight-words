import { AVATARS, MAX_NAME_LENGTH } from "../../shared/types"

export type Profile = { name: string; avatar: string }

const read = (key: string): string | null => {
	try { return localStorage.getItem(key) } catch { return null }
}
const write = (key: string, value: string): void => {
	try { localStorage.setItem(key, value) } catch { /* private mode: keep going, just don't remember */ }
}

let memoryToken: string | null = null

/** Secret proving ownership of a seat. */
export const getToken = (): string => {
	const saved = read("uno.token") ?? memoryToken
	if (saved) return saved
	// randomUUID needs a secure context; a phone on a LAN dev server doesn't have one.
	const token = crypto.randomUUID?.()
		?? Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("")
	memoryToken = token
	write("uno.token", token)
	return token
}

export const loadProfile = (): Profile | null => {
	try {
		const p = JSON.parse(read("uno.profile") ?? "null") as Profile | null
		if (p && typeof p.name === "string" && p.name.trim() && typeof p.avatar === "string") return p
	} catch { /* corrupt: ask again */ }
	return null
}

export const saveProfile = (p: Profile): void => write("uno.profile", JSON.stringify(p))

export const cleanName = (name: string): string => name.replace(/\s+/g, " ").trim().slice(0, MAX_NAME_LENGTH)
export const randomAvatar = (): string => AVATARS[Math.floor(Math.random() * AVATARS.length)]
