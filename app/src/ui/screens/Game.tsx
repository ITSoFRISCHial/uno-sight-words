import { Component, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import type { RoomView } from "../../../shared/types"
import { cardLabel } from "../../cards/paintCard"
import { draw, leaveRoom, playSelected, setChatOpen, subscribe, tapCard, throwCard, useRoom } from "../../net/store"
import { COLOR_NAME, COLOR_SHAPE, Sheet } from "../bits"
import { Chat, ChatButton } from "../game/Chat"
import { Afk, Banners, ColorChooser, Notice, Reconnecting, Winner } from "../game/Overlays"
import { Face, Seat } from "../game/Seats"
import { SettingsButton } from "../game/Settings"
import { Table3D, can3D, useMediaQuery, useReducedMotion, useSettings } from "../settings"
import { Table2D } from "../Table2D"
import { seatOrder, type TableProps } from "../tableContract"

/** If the 3D table can't load or crashes, keep playing on the flat one. */
class Fallback extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
	state = { failed: false }
	static getDerivedStateFromError() { return { failed: true } }
	componentDidCatch(error: unknown) { console.error("3D table failed", error) }
	render() { return this.state.failed ? this.props.fallback : this.props.children }
}

const useHeight = () => {
	const [height, setHeight] = useState(0)
	const observer = useRef<ResizeObserver | null>(null)
	const ref = useCallback((el: HTMLElement | null) => {
		observer.current?.disconnect()
		if (!el) return
		observer.current = new ResizeObserver(() => setHeight(el.offsetHeight))
		observer.current.observe(el)
		setHeight(el.offsetHeight)
	}, [])
	return [ref, height] as const
}

/** Screen-reader and keyboard controls for the cards, which are pictures (or 3D objects) on the table. */
const HiddenControls = ({ view }: { view: RoomView }) => {
	const selected = useRoom(s => s.selected)
	const mine = view.status === "playing" && view.you !== null && view.currentPlayerId === view.you
	const lead = view.hand.find(c => c.id === selected[0])
	return (
		<ul className="hidden-controls" aria-label="Your cards">
			{view.hand.map(card => {
				const usable = mine && (card.playable || card.type === lead?.type)
				const name = card.color === "black" ? cardLabel(card) : `${card.color} ${cardLabel(card)}`
				return (
					<li key={card.id}>
						<button aria-disabled={!usable} aria-pressed={lead ? selected.includes(card.id) : undefined} onClick={() => tapCard(card.id)}>
							{usable ? `Play ${name}` : `${name}, cannot play now`}
						</button>
					</li>
				)
			})}
			{view.canDraw && <li><button onClick={draw}>Draw a card</button></li>}
		</ul>
	)
}

export const Game = ({ view, goHome }: { view: RoomView; goHome: () => void }) => {
	const selected = useRoom(s => s.selected)
	const pendingPlay = useRoom(s => s.pendingPlay)
	const drawing = useRoom(s => s.drawing)
	const chatOpen = useRoom(s => s.chatOpen)
	const { mode, world } = useSettings()
	const reducedMotion = useReducedMotion()
	const short = useMediaQuery("(max-height: 500px) and (orientation: landscape)")
	const compact = useMediaQuery("(max-height: 640px) and (orientation: portrait)")
	const roomy = useMediaQuery("(min-width: 700px) and (min-height: 700px)")
	const [topRef, topHeight] = useHeight()
	const [dockRef, dockHeight] = useHeight()
	const [leaving, setLeaving] = useState(false)

	const playing = view.status === "playing"
	const me = view.players.find(p => p.id === view.you)
	const current = view.players.find(p => p.id === view.currentPlayerId)
	const mine = playing && !!me && current?.id === me.id
	const others = me ? seatOrder(view).slice(1) : view.players

	useEffect(() => {
		if (!playing || !me) return
		const warn = (e: BeforeUnloadEvent) => e.preventDefault()
		addEventListener("beforeunload", warn)
		return () => removeEventListener("beforeunload", warn)
	}, [playing, !!me]) // eslint-disable-line react-hooks/exhaustive-deps

	const seatsHeight = short || others.length === 0 ? 4 : compact ? 78 : roomy ? 126 : 96
	const props: TableProps = {
		view, subscribe, selected, onTapCard: tapCard, onThrowCard: throwCard, onDraw: draw,
		pendingPlay, worldId: world, reducedMotion,
		insets: { top: topHeight + seatsHeight, bottom: dockHeight },
	}
	const flat = <Table2D {...props} />
	const Three = can3D && (mode === "3d" || (mode === "auto" && !reducedMotion)) ? Table3D : null

	const turnText = !playing ? "Game over" : mine ? "Your turn!" : current ? `${current.name}’s turn` : "Starting…"
	const seats = others.map((p, i) => <Seat key={p.id} view={view} player={p} slot={i} of={others.length} />)

	const leave = () => {
		leaveRoom()
		goHome()
	}

	return (
		<main className={`game ${mine ? "my-turn" : ""} ${short ? "short" : ""} ${compact ? "compact" : ""} ${roomy ? "roomy" : ""} ${reducedMotion ? "calm" : ""}`}>
			{Three ? (
				<Fallback fallback={flat}>
					<Suspense fallback={flat}><Three {...props} /></Suspense>
				</Fallback>
			) : flat}

			<header className="topbar" ref={topRef}>
				<button className="round" onClick={() => setLeaving(true)} aria-label="Leave the game">🏠</button>
				{short ? <ul className="players in-bar">{seats}</ul> : <span className="spacer room-code">{view.code}</span>}
				{me && <ChatButton onClick={() => setChatOpen(true)} />}
				<SettingsButton />
			</header>
			{!short && <ul className={`players around ${others.length <= 3 ? "few" : ""}`} style={{ top: topHeight }}>{seats}</ul>}

			<footer className="dock" ref={dockRef}>
				<div className="pills">
					{view.activeColor
						? <span className={`pill color c-${view.activeColor}`}><span aria-hidden="true">{COLOR_SHAPE[view.activeColor]}</span> {COLOR_NAME[view.activeColor]}</span>
						: playing && <span className="pill">Any colour</span>}
					{playing && view.players.length > 2 && (
						<span className="pill" aria-label={view.direction === 1 ? "Turns go to the left" : "Turns go to the right"}>
							<span className="arrow" aria-hidden="true">{view.direction === 1 ? "↻" : "↺"}</span> {view.direction === 1 ? "This way" : "Other way"}
						</span>
					)}
					{view.pendingDraw > 0 && <span className="pill combo">+{view.pendingDraw} cards</span>}
					{!me && <span className="pill">👀 You are watching</span>}
				</div>
				<div className="action-row">
					{me && <span className={`me ${mine ? "current" : ""}`}><Face view={view} player={me} /></span>}
					<strong className="turn-text">{turnText}</strong>
					{selected.length > 0 ? (
						<button className="toy toy-leaf toy-big pulse" onClick={playSelected}>
							Play {selected.length > 1 ? `${selected.length} cards` : "it"}
						</button>
					) : view.canDraw ? (
						<button className="toy toy-sun toy-big pulse" onClick={draw} disabled={drawing}>{view.drawCount === 0 && view.discard.length < 10 ? "Pass" : "Draw a card"}</button>
					) : null}
				</div>
				{selected.length > 0 && <p className="hint">Tap matching cards to add them</p>}
			</footer>

			<HiddenControls view={view} />
			<div className="sr-only" aria-live="polite">{turnText}</div>
			<Banners />
			<Notice />
			<Reconnecting />
			<ColorChooser view={view} />
			{view.status === "ended" && <Winner view={view} goHome={goHome} />}
			<Afk view={view} />
			{chatOpen && me && <Chat />}
			{leaving && (
				<Sheet title="Leave the game?" onClose={() => setLeaving(false)} className="centre">
					<button className="toy toy-huge toy-leaf" onClick={() => setLeaving(false)}>Keep playing</button>
					<button className="toy toy-paper" onClick={leave}>Leave</button>
				</Sheet>
			)}
		</main>
	)
}
