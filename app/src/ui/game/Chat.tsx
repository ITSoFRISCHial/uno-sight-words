import { useEffect, useRef, useState } from "react"
import { MAX_CHAT_LENGTH } from "../../../shared/types"
import { sendChat, setChatOpen, useRoom } from "../../net/store"
import { Sheet } from "../bits"

const QUICK = ["👋", "😀", "🎉", "👍", "😮", "❤️"]

export const ChatButton = ({ onClick }: { onClick: () => void }) => {
	const unread = useRoom(s => s.unread)
	return (
		<button className="round" onClick={onClick} aria-label={unread ? `Chat, ${unread} new messages` : "Chat"}>
			💬{unread > 0 && <span className="badge">{unread > 9 ? "9+" : unread}</span>}
		</button>
	)
}

export const Chat = () => {
	const messages = useRoom(s => s.chat)
	const you = useRoom(s => s.view?.you)
	const [text, setText] = useState("")
	const end = useRef<HTMLDivElement>(null)

	useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }) }, [messages.length])

	return (
		<Sheet title="Chat" onClose={() => setChatOpen(false)} className="chat">
			<div className="messages" role="log">
				{messages.length === 0 && <p>Say hello!</p>}
				{messages.map(m => (
					<p key={m.id} className={m.playerId === you ? "mine" : ""}><strong>{m.name}</strong> {m.text}</p>
				))}
				<div ref={end} />
			</div>
			<div className="quick">
				{QUICK.map(q => <button key={q} onClick={() => sendChat(q)} aria-label={`Send ${q}`}>{q}</button>)}
			</div>
			<form onSubmit={e => {
				e.preventDefault()
				const value = text.trim()
				if (value && sendChat(value)) setText("")
			}}>
				<input value={text} maxLength={MAX_CHAT_LENGTH} onChange={e => setText(e.target.value)} aria-label="Message" placeholder="Type a message" enterKeyHint="send" />
				<button className="toy toy-leaf" disabled={!text.trim()}>Send</button>
			</form>
		</Sheet>
	)
}
