import { useEffect, useState } from "react"
import { COLORS, type GameEvent, type RoomView } from "../../../shared/types"
import { cancelColor, chooseColor, leaveRoom, sendBack, sendReady, subscribe, useRoom } from "../../net/store"
import { COLOR_NAME, COLOR_SHAPE, Sheet } from "../bits"

export const Reconnecting = () => {
	const lost = useRoom(s => s.connection === "lost")
	return lost ? <div className="reconnecting" role="status"><span aria-hidden="true" className="spin">🔄</span> Reconnecting…</div> : null
}

export const Notice = () => {
	const notice = useRoom(s => s.notice)
	const [shown, setShown] = useState<number | null>(null)
	useEffect(() => {
		if (!notice) return
		setShown(notice.id)
		const t = setTimeout(() => setShown(null), 2200)
		return () => clearTimeout(t)
	}, [notice])
	return <div className="notice" role="status">{notice && shown === notice.id ? <span>{notice.text}</span> : null}</div>
}

const describe = (e: GameEvent, view: RoomView): { icon: string; text: string } | null => {
	const who = (id: string) => (id === view.you ? "You" : view.players.find(p => p.id === id)?.name ?? "Someone")
	const you = "playerId" in e && e.playerId === view.you
	switch (e.type) {
		case "skipped": return { icon: "🚫", text: `${who(e.playerId)} ${you ? "miss" : "misses"} a turn` }
		case "reversed": return { icon: "🔁", text: "Turn around! The other way now" }
		case "drew": return e.reason === "penalty" ? { icon: "🃏", text: `${who(e.playerId)} ${you ? "take" : "takes"} ${e.count} cards` } : null
		case "combo": return { icon: "➕", text: `${e.amount} cards waiting!` }
		case "uno": return { icon: "☝️", text: you ? "UNO! One card left" : `UNO! ${who(e.playerId)} has one card` }
		case "reshuffled": return { icon: "🔀", text: "Shuffling the cards" }
		case "color_chosen": return { icon: COLOR_SHAPE[e.color], text: `${who(e.playerId)} picked ${COLOR_NAME[e.color]}` }
		default: return null
	}
}

/** Big short messages for things that happen at the table. */
export const Banners = () => {
	const [queue, setQueue] = useState<{ id: number; icon: string; text: string }[]>([])
	useEffect(() => {
		let n = 0
		return subscribe((events, view) => {
			const next = events.flatMap(e => {
				const d = describe(e, view)
				return d ? [{ id: ++n + Date.now(), ...d }] : []
			})
			if (next.length) setQueue(q => [...q, ...next].slice(-4))
		})
	}, [])
	const head = queue[0]
	useEffect(() => {
		if (!head) return
		const t = setTimeout(() => setQueue(q => q.slice(1)), queue.length > 2 ? 1000 : 1800)
		return () => clearTimeout(t)
	}, [head?.id]) // eslint-disable-line react-hooks/exhaustive-deps
	return (
		<div className="banners" role="status">
			{head && <div key={head.id} className="banner"><span aria-hidden="true">{head.icon}</span> {head.text}</div>}
		</div>
	)
}

export const ColorChooser = ({ view }: { view: RoomView }) => {
	const pick = useRoom(s => s.wildPick)
	if (!pick) return null
	return (
		<Sheet title="Pick a colour" onClose={cancelColor} className="colors">
			<div className="color-grid">
				{COLORS.map(c => {
					const have = view.hand.filter(card => card.color === c && !pick.ids.includes(card.id)).length
					return (
						<button key={c} className={`color-choice c-${c}`} onClick={() => chooseColor(c)}>
							<span className="shape" aria-hidden="true">{COLOR_SHAPE[c]}</span>
							<span className="color-name">{COLOR_NAME[c]}</span>
							<small>you have {have}</small>
						</button>
					)
				})}
			</div>
		</Sheet>
	)
}

export const Afk = ({ view }: { view: RoomView }) => {
	const me = view.players.find(p => p.id === view.you)
	if (me?.status !== "afk" || view.status !== "playing") return null
	return (
		<Sheet title="Are you still there?" className="centre">
			<div className="big-face bounce" aria-hidden="true">{me.avatar}</div>
			<p>We are playing your turns for you.</p>
			<button className="toy toy-huge toy-leaf pulse" onClick={sendBack}>I’m here!</button>
		</Sheet>
	)
}

export const Winner = ({ view, goHome }: { view: RoomView; goHome: () => void }) => {
	const winner = view.players.find(p => p.id === view.winnerId)
	const me = view.players.find(p => p.id === view.you)
	// Give the last card time to land.
	const [shown, setShown] = useState(false)
	useEffect(() => {
		const t = setTimeout(() => setShown(true), 900)
		return () => clearTimeout(t)
	}, [])
	if (!shown) return null
	const iWon = !!winner && winner.id === view.you
	const title = iWon ? "You win!" : winner ? `${winner.name} wins!` : "Game over"
	const quit = () => {
		leaveRoom()
		goHome()
	}
	return (
		<div className="winner" role="dialog" aria-modal="true" aria-label={title}>
			<div className="confetti" aria-hidden="true">
				{Array.from({ length: 36 }, (_, i) => (
					<i key={i} className={`c-${COLORS[i % 4]}`} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 9) * -0.4}s`, animationDuration: `${2.6 + (i % 5) * 0.4}s` }} />
				))}
			</div>
			<div className="winner-face" aria-hidden="true"><span className="crown">👑</span>{winner?.avatar ?? "🎉"}</div>
			<h1>{title}</h1>
			{!iWon && me && <p>Good game! Play again?</p>}
			{!me && <p>👀 You are watching</p>}
			{me && (me.ready ? (
				<p className="waiting-friends" role="status">
					Waiting for {view.players.filter(p => !p.ready).map(p => p.name).join(", ") || "the game"}…
				</p>
			) : (
				<button className="toy toy-huge toy-leaf pulse" onClick={() => sendReady(true)}>{view.players.filter(p => p.status !== "offline").length < 2 ? "Practise by myself" : "Play again"}</button>
			))}
			<button className="toy toy-paper" onClick={quit}>Go home</button>
		</div>
	)
}
