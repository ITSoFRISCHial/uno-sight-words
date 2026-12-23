import { useEffect, useState } from "react"
import { playSound } from "../../audio"
import { cleanName, loadProfile, randomAvatar, saveProfile, type Profile } from "../../net/identity"
import { connectRoom, useRoom, type Fatal } from "../../net/store"
import { CodeBlocks, ProfileFields } from "../bits"
import { Game } from "./Game"
import { Lobby } from "./Lobby"

const PROBLEMS: Record<Fatal, { title: string; text: string }> = {
	room_not_found: { title: "We can't find that game", text: "It may be over, or a letter is different. Check the code or start a new game." },
	replaced: { title: "Playing in another tab", text: "This game is open somewhere else. You can bring it back here." },
	bad_token: { title: "This seat is not yours", text: "Go home and join again." },
}

/** Opening a shared link asks only for a name and an animal. */
const JoinAs = ({ code, onDone, goHome }: { code: string; onDone: (p: Profile) => void; goHome: () => void }) => {
	const [profile, setProfile] = useState<Profile>(() => ({ name: "", avatar: randomAvatar() }))
	const name = cleanName(profile.name)
	return (
		<main className="page narrow">
			<header className="join-head">
				<h1>Join the game</h1>
				<CodeBlocks code={code} />
			</header>
			<form
				className="board"
				onSubmit={e => {
					e.preventDefault()
					if (!name) return playSound("error")
					const p = { name, avatar: profile.avatar }
					saveProfile(p)
					onDone(p)
				}}
			>
				<ProfileFields profile={profile} onChange={setProfile} />
				<button className="toy toy-huge toy-leaf" disabled={!name}>Let’s play</button>
			</form>
			<button className="link" onClick={goHome}>Go home</button>
		</main>
	)
}

export const Room = ({ code, goHome }: { code: string; goHome: () => void }) => {
	const [profile, setProfile] = useState(loadProfile)
	const view = useRoom(s => s.view)
	const fatal = useRoom(s => s.fatal)
	const [slow, setSlow] = useState(false)
	const [attempt, setAttempt] = useState(0)

	useEffect(() => {
		if (!profile) return
		const disconnect = connectRoom(code, profile)
		const timer = setTimeout(() => setSlow(true), 6000)
		return () => {
			clearTimeout(timer)
			disconnect()
		}
	}, [code, profile, attempt])

	if (!profile) return <JoinAs code={code} onDone={setProfile} goHome={goHome} />

	if (fatal) return (
		<main className="page narrow centre">
			<div className="big-face" aria-hidden="true">🦉</div>
			<h1>{PROBLEMS[fatal].title}</h1>
			<p>{PROBLEMS[fatal].text}</p>
			{fatal === "replaced" && <button className="toy toy-huge toy-leaf" onClick={() => setAttempt(n => n + 1)}>Play here</button>}
			<button className="toy toy-huge toy-sun" onClick={goHome}>Go home</button>
		</main>
	)

	if (!view) return (
		<main className="page narrow centre">
			<div className="big-face bounce" aria-hidden="true">{profile.avatar}</div>
			<h1 role="status">{slow ? "Still trying to get in…" : "Opening the game…"}</h1>
			{slow && <p>Check that the internet is on.</p>}
			{slow && <button className="toy toy-sun" onClick={goHome}>Go home</button>}
		</main>
	)

	return view.status === "waiting" ? <Lobby view={view} goHome={goHome} /> : <Game view={view} goHome={goHome} />
}
