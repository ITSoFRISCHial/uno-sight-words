import { useState } from "react"
import type { RoomView } from "../../../shared/types"
import { displayWord } from "../../../shared/words"
import { loadProfile, randomAvatar } from "../../net/identity"
import { leaveRoom, sendReady, setChatOpen, takeSeat, useRoom } from "../../net/store"
import { CodeBlocks } from "../bits"
import { Chat, ChatButton } from "../game/Chat"
import { Reconnecting, Notice } from "../game/Overlays"
import { SettingsButton } from "../game/Settings"

export const Lobby = ({ view, goHome }: { view: RoomView; goHome: () => void }) => {
	const chatOpen = useRoom(s => s.chatOpen)
	const [copied, setCopied] = useState<string | null>(null)
	const me = view.players.find(p => p.id === view.you)
	const present = view.players.filter(p => p.status !== "offline").length
	const alone = present < 2
	const free = view.players.length < view.maxPlayers || present < view.players.length
	const seats = Math.min(view.maxPlayers, Math.max(4, view.players.length + 1))
	const waitingFor = view.players.filter(p => !p.ready && p.id !== view.you).map(p => p.name)

	const invite = async () => {
		const url = `${location.origin}/${view.code}`
		try {
			if (navigator.share) {
				await navigator.share({ title: "UNO Sight Words", text: `Play with me! Code ${view.code}`, url })
				return
			}
			await navigator.clipboard.writeText(url)
			setCopied("Link copied. Send it to a friend.")
		} catch (e) {
			// Closing the share sheet is not a failure.
			if ((e as Error).name !== "AbortError") setCopied(url)
		}
	}

	const leave = () => {
		leaveRoom()
		goHome()
	}

	return (
		<main className="page lobby">
			<nav className="bar">
				<button className="round" onClick={leave} aria-label="Leave and go home">🏠</button>
				<span className="spacer" />
				{me && <ChatButton onClick={() => setChatOpen(true)} />}
				<SettingsButton />
			</nav>

			<header className="lobby-code">
				<h1>Game code</h1>
				<CodeBlocks code={view.code} />
				<button className={`toy ${alone ? "toy-sun toy-big" : "toy-paper"}`} onClick={() => void invite()}>Invite friends</button>
				{copied && <p role="status">{copied}</p>}
			</header>

			<ul className="seats" aria-label="Players at the table">
				{Array.from({ length: seats }, (_, i) => {
					const p = view.players[i]
					if (!p) return (
						<li key={`empty-${i}`} className="seat empty">
							<span className="seat-face" aria-hidden="true">+</span>
							<span className="seat-name">Empty seat</span>
						</li>
					)
					return (
						<li key={p.id} className={`seat ${p.ready ? "is-ready" : ""} ${p.status === "offline" ? "is-away" : ""}`}>
							<span className="seat-face" aria-hidden="true">{p.avatar}</span>
							<span className="seat-name">{p.name}{p.id === view.you ? " (you)" : ""}</span>
							<span className="seat-state">{p.status === "offline" ? "Away" : p.ready ? "✓ Ready" : "Not ready"}</span>
						</li>
					)
				})}
			</ul>

			<section className="words" aria-label="Words in this game">
				<h2>Words in this game</h2>
				<ul>{view.words.map(w => <li key={w}>{displayWord(w)}</li>)}</ul>
			</section>

			<div className="lobby-action">
				{!me ? free ? (
					<button className="toy toy-huge toy-leaf pulse" onClick={() => takeSeat(loadProfile() ?? { name: "Player", avatar: randomAvatar() })}>Take a seat</button>
				) : <p className="watching" role="status">This table is full. You can watch.</p>
					: alone && !me.ready ? (
						<>
							<p className="waiting-friends" role="status">Waiting for friends…</p>
							<button className="toy toy-paper" onClick={() => sendReady(true)}>Practise by myself</button>
							<p>Friends can still join while you practise.</p>
						</>
					) : (
						<>
							<button className={`toy toy-huge ${me.ready ? "toy-paper" : "toy-leaf pulse"}`} aria-pressed={me.ready} onClick={() => sendReady(!me.ready)}>
								{me.ready ? "✓ You are ready" : "I’m ready!"}
							</button>
							<p role="status">
								{me.ready
									? waitingFor.length ? `Waiting for ${waitingFor.join(", ")}. Press again to stop.` : "Starting…"
									: "The game starts when everyone is ready."}
							</p>
						</>
					)}
			</div>

			{chatOpen && <Chat />}
			<Reconnecting />
			<Notice />
		</main>
	)
}
