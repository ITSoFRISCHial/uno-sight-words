import { useEffect, useRef, useState } from "react"
import { CODE_ALPHABET, CODE_LENGTH, isPractice, type Card } from "../../../shared/types"
import { playSound } from "../../audio"
import { createRoom, findRoom, TooMany } from "../../net/api"
import { cleanName, loadProfile, randomAvatar, saveProfile, type Profile } from "../../net/identity"
import { useOpenRooms } from "../../net/lobby"
import { isMock } from "../../net/mockFlag"
import { CodeBlocks, ProfileFields } from "../bits"
import { CardImage } from "../cardImage"

const HERO: Card[] = [
	{ id: "h1", type: "1", color: "red", word: "look" },
	{ id: "h2", type: "2", color: "yellow", word: "play" },
	{ id: "h3", type: "3", color: "blue", word: "you" },
]

export const Home = ({ go }: { go: (code: string) => void }) => {
	const [profile, setProfile] = useState<Profile>(() => loadProfile() ?? { name: "", avatar: randomAvatar() })
	const [isPrivate, setPrivate] = useState(false)
	const [code, setCode] = useState("")
	const [busy, setBusy] = useState(false)
	const [problem, setProblem] = useState<{ where: "name" | "new" | "code"; text: string } | null>(null)
	const nameRef = useRef<HTMLInputElement>(null)
	const rooms = useOpenRooms()
	const joinRef = useRef<HTMLFormElement>(null)
	const [typing, setTyping] = useState(false)

	// Phone keyboards cover the lower half of the page, so lift the join box to the top while typing.
	useEffect(() => {
		if (!typing) return
		const lift = () => joinRef.current?.scrollIntoView({ block: "start" })
		lift()
		// again once the keyboard has finished sliding up and the browser has done its own scrolling
		const later = setTimeout(lift, 350)
		window.visualViewport?.addEventListener("resize", lift)
		return () => {
			clearTimeout(later)
			window.visualViewport?.removeEventListener("resize", lift)
		}
	}, [typing])

	const change = (p: Profile) => {
		setProfile(p)
		setProblem(null)
		const name = cleanName(p.name)
		if (name) saveProfile({ name, avatar: p.avatar })
	}

	const ready = (): Profile | null => {
		const name = cleanName(profile.name)
		if (!name) {
			playSound("error")
			setProblem({ where: "name", text: "Type your name first" })
			nameRef.current?.focus()
			return null
		}
		const p = { name, avatar: profile.avatar }
		saveProfile(p)
		return p
	}

	const newGame = async () => {
		const p = ready()
		if (!p || busy) return
		playSound("tap")
		setBusy(true)
		try {
			go(isMock ? "BDFG" : await createRoom(p.name, !isPrivate))
		} catch (e) {
			setProblem({ where: "new", text: e instanceof TooMany ? "That was a lot of new games! Try again in a minute." : "Could not make a game. Check the internet and try again." })
			setBusy(false)
		}
	}

	const join = async (value: string) => {
		if (value.length < CODE_LENGTH) {
			setProblem({ where: "code", text: `Type all ${CODE_LENGTH} letters` })
			return
		}
		if (!ready() || busy) return
		setBusy(true)
		try {
			if (!isMock && !(await findRoom(value))) {
				playSound("error")
				setProblem({ where: "code", text: "No game has that code. Check the letters." })
				setBusy(false)
				return
			}
		} catch { /* the room screen keeps trying */ }
		go(value)
	}

	const open = rooms?.filter(r => r.status !== "ended")

	return (
		<main className="page home" style={typing ? { paddingBottom: "80dvh" } : undefined}>
			<header className="hero">
				<div className="hero-cards" aria-hidden="true">
					{HERO.map(c => <CardImage key={c.id} card={c} width={84} />)}
				</div>
				<h1><span className="logo">UNO</span> Sight Words</h1>
			</header>

			<div className="home-columns">
				<section className="board" aria-labelledby="who">
					<h2 id="who">Who is playing?</h2>
					<ProfileFields profile={profile} onChange={change} nameRef={nameRef} />
					{problem?.where === "name" && <p className="problem" role="alert">{problem.text}</p>}
				</section>

				<div className="home-play">
					<button className="toy toy-huge toy-sun" onClick={newGame} disabled={busy}>New game</button>
					<label className="switch">
						<input type="checkbox" checked={isPrivate} onChange={e => setPrivate(e.target.checked)} />
						<span className="track" aria-hidden="true" />
						<span>Secret game (only friends with the code)</span>
					</label>
					{problem?.where === "new" && <p className="problem" role="alert">{problem.text}</p>}

					<form ref={joinRef} style={{ scrollMarginTop: "calc(12px + var(--safe-t))" }} className="board join" onSubmit={e => { e.preventDefault(); void join(code) }}>
						<h2><label htmlFor="code">Join with a code</label></h2>
						<div className="code-entry">
							<CodeBlocks code={code} />
							<input
								id="code" value={code} autoComplete="off" autoCorrect="off" autoCapitalize="characters" spellCheck={false}
								aria-label="Game code, 4 letters" enterKeyHint="go"
								onFocus={() => setTyping(matchMedia("(pointer: coarse)").matches)}
								onBlur={() => setTyping(false)}
								onChange={e => {
									const next = [...e.target.value.toUpperCase()].filter(ch => CODE_ALPHABET.includes(ch)).join("").slice(0, CODE_LENGTH)
									setCode(next)
									setProblem(null)
								}}
							/>
						</div>
						{/* keeps the keyboard up so the page does not shift under the finger mid-tap */}
						<button className="toy toy-leaf" onPointerDown={e => e.preventDefault()} disabled={busy || code.length < CODE_LENGTH}>Join</button>
						{problem?.where === "code" && <p className="problem" role="alert">{problem.text}</p>}
					</form>

					<section aria-labelledby="open" className="open-games">
						<h2 id="open">Games you can join</h2>
						{!open && <p>Looking for games…</p>}
						{open?.length === 0 && <p>No games yet. Press “New game” to start one.</p>}
						<ul>
							{open?.map(r => {
								const watch = (r.status !== "waiting" && !isPractice(r)) || r.players.length >= r.maxPlayers
								return (
									<li key={r.code}>
										<button onClick={() => void join(r.code)} disabled={busy}>
											<span className="faces" aria-hidden="true">{r.players.slice(0, 4).map((p, i) => <span key={i}>{p.avatar}</span>)}</span>
											<span className="who">
												<strong>{r.title}’s game</strong>
												<small>{r.code}, {r.players.length} {r.players.length === 1 ? "player" : "players"}</small>
											</span>
											<span className={`go ${watch ? "watch" : ""}`}>{watch ? "Watch" : "Join"}</span>
										</button>
									</li>
								)
							})}
						</ul>
					</section>
				</div>
			</div>
		</main>
	)
}
