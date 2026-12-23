import type { RoomSummary } from "../../shared/types"

/** `?mock` runs against a fake room in the browser, in development only. */
export const isMock = import.meta.env.DEV && new URLSearchParams(location.search).has("mock")

export const mockRooms: RoomSummary[] = isMock ? [
	{ code: "BDFG", title: "Maya", status: "waiting", players: [{ name: "Maya", avatar: "🦊" }], maxPlayers: 8, createdAt: 2 },
	{ code: "KMNP", title: "Theodore", status: "playing", players: [{ name: "Theodore", avatar: "🐼" }, { name: "Ana", avatar: "🐸" }], maxPlayers: 8, createdAt: 1 },
] : []
