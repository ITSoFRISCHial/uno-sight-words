import { useEffect, useState } from "react"
import type { LobbyMessage, RoomSummary } from "../../shared/types"
import { isMock, mockRooms } from "./mockFlag"
import { openLink, wsUrl } from "./socket"

/** Open games, live. null until the first list arrives. */
export const useOpenRooms = (): RoomSummary[] | null => {
	const [rooms, setRooms] = useState<RoomSummary[] | null>(null)
	useEffect(() => {
		if (isMock) {
			setRooms(mockRooms)
			return
		}
		const link = openLink(wsUrl("/api/lobby/ws"), {
			onOpen: () => {},
			onDown: () => {},
			onMessage: data => {
				const msg = JSON.parse(data) as LobbyMessage
				if (msg.t === "rooms") setRooms(msg.rooms)
			},
		})
		return link.close
	}, [])
	return rooms
}
