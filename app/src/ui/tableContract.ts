import type { Card, Color, GameEvent, RoomView, ThrowInfo } from "../../shared/types"

/**
 * Both table renderers (3D and 2D) take exactly these props. The HUD (names, timer,
 * colour chooser, chat, banners, buttons) is DOM, shared, and drawn above the renderer.
 *
 * The renderer decides nothing about rules: it reports intent and shows `view`.
 */
export type TableProps = {
	view: RoomView
	/** Subscribe to event batches; each comes with the view it led to. Returns unsubscribe. */
	subscribe: (fn: (events: GameEvent[], view: RoomView) => void) => () => void
	/** Cards currently picked for a multi-card play (same type), in play order. */
	selected: string[]
	/** Tap on a playable hand card. */
	onTapCard: (cardId: string) => void
	/** Card thrown or dropped on the pile. HUD asks for a colour first if it is wild. */
	onThrowCard: (cardId: string, info: ThrowInfo) => void
	onDraw: () => void
	/** Cards on their way to the server: hide them from the hand and show them on the pile. */
	pendingPlay: { cards: Card[]; color?: Color } | null
	worldId: string
	reducedMotion: boolean
	/** Pixels covered by the HUD at the top and bottom, so nothing important is drawn underneath. `side`: notch, both sides. */
	insets: { top: number; bottom: number; side?: number }
}

/** Seat order for a viewer: you first (bottom), then others in play order clockwise. */
export const seatOrder = (view: RoomView): RoomView["players"] => {
	const i = Math.max(0, view.players.findIndex(p => p.id === view.you))
	return [...view.players.slice(i), ...view.players.slice(0, i)]
}
