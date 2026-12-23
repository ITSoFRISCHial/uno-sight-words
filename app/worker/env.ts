import type { Lobby } from "./lobby.ts"
import type { Room } from "./room.ts"

export type Env = {
	ROOM: DurableObjectNamespace<Room>
	LOBBY: DurableObjectNamespace<Lobby>
	ASSETS?: Fetcher
	/** Ten new rooms a minute per address. Absent in tests. */
	CREATE_LIMIT?: RateLimit
}
