import { useEffect, useState, type CSSProperties } from "react"
import type { PublicPlayer, RoomView } from "../../../shared/types"
import { useRoom } from "../../net/store"

/** Fraction of the turn left, 0..1; null when no timer runs. */
const useTimeLeft = (view: RoomView, active: boolean): number | null => {
	const skew = useRoom(s => s.clockSkew)
	const [, tick] = useState(0)
	const running = active && view.status === "playing" && view.turnEndsAt !== null
	useEffect(() => {
		if (!running) return
		const t = setInterval(() => tick(n => n + 1), 250)
		return () => clearInterval(t)
	}, [running])
	if (!running) return null
	return Math.max(0, Math.min(1, (view.turnEndsAt! - Date.now() - skew) / (view.turnSeconds * 1000)))
}

export const Face = ({ view, player }: { view: RoomView; player: PublicPlayer }) => {
	const current = view.status === "playing" && view.currentPlayerId === player.id
	const left = useTimeLeft(view, current)
	return (
		<span className={`face ${left !== null && left < 0.25 ? "hurry" : ""}`} style={{ "--left": left ?? (current ? 1 : 0) } as CSSProperties} aria-hidden="true">
			<span>{player.avatar}</span>
		</span>
	)
}

/** Where opponents sit on a tall screen, clockwise from your left: [side or % across, row]. */
type Slot = ["L" | "R" | number, number]
const SLOTS: Slot[][] = [
	[],
	[[50, 0]],
	[[25, 0], [75, 0]],
	[[18, 0], [50, 0], [82, 0]],
	[[13, 0], [37, 0], [63, 0], [87, 0]],
	[[10, 0], [30, 0], [50, 0], [70, 0], [90, 0]],
	[["L", 2], ["L", 1], [33, 0], [67, 0], ["R", 1], ["R", 2]],
	[["L", 2], ["L", 1], [27, 0], [50, 0], [73, 0], ["R", 1], ["R", 2]],
]
/** Short phones have no height for two seats down each side, so more people go across the top. */
const TIGHT: Record<number, Slot[]> = {
	6: [["L", 1], [13, 0], [37, 0], [63, 0], [87, 0], ["R", 1]],
	7: [["L", 1], [10, 0], [30, 0], [50, 0], [70, 0], [90, 0], ["R", 1]],
}
const ROW_Y = [0, 94, 184]

export type Spot = { x: number; y: number; width: number; bounds: number }

export const Seat = ({ view, player, slot, of, spot, tight }: {
	view: RoomView; player: PublicPlayer; slot: number; of: number; spot?: Spot; tight?: boolean
}) => {
	const current = view.status === "playing" && view.currentPlayerId === player.id
	const [x, row] = ((tight && TIGHT[of]) || SLOTS[Math.min(of, 7)])[slot] ?? [50, 0]
	const away = player.status !== "online"
	const top = `calc(${ROW_Y[row]}px * var(--seat-k, 1))`
	const style: CSSProperties = spot
		? { left: Math.max(spot.width / 2 + 2, Math.min(spot.bounds - spot.width / 2 - 2, spot.x)), top: spot.y, width: spot.width, translate: "-50% 0" }
		: x === "L" ? { left: 2, top } : x === "R" ? { right: 2, top } : { left: `${x}%`, top, translate: "-50% 0" }
	return (
		<li
			data-seat={player.id}
			className={`player ${current ? "current" : ""} ${away ? "away" : ""}`}
			style={style}
			aria-label={`${player.name}, ${player.cardCount} cards${current ? ", playing now" : ""}${away ? `, ${player.status === "afk" ? "asleep" : "away"}` : ""}`}
		>
			<Face view={view} player={player} />
			{view.status === "playing" && (
				<span className={`count ${player.cardCount === 1 ? "one" : ""}`} aria-hidden="true">{player.cardCount}</span>
			)}
			<span className="player-name" aria-hidden="true">{player.name}</span>
			{away && <span className="zzz" aria-hidden="true">{player.status === "afk" ? "💤" : "📡"}</span>}
		</li>
	)
}
