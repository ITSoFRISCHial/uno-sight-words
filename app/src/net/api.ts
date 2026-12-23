import type { RoomSummary } from "../../shared/types"

export class TooMany extends Error {}

export const createRoom = async (name: string, isPublic: boolean): Promise<string> => {
	const res = await fetch("/api/rooms", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ name, isPublic }),
	})
	if (res.status === 429) throw new TooMany()
	if (!res.ok) throw new Error(`create failed: ${res.status}`)
	return ((await res.json()) as { code: string }).code
}

/** null when the room doesn't exist. Throws when we couldn't find out. */
export const findRoom = async (code: string): Promise<RoomSummary | null> => {
	const res = await fetch(`/api/rooms/${code}`)
	if (res.status === 404) return null
	if (!res.ok) throw new Error(`lookup failed: ${res.status}`)
	return (await res.json()) as RoomSummary
}
