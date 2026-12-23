import { useEffect, useRef, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { AVATARS, CODE_LENGTH, MAX_NAME_LENGTH, type Color } from "../../shared/types"
import { playSound } from "../audio"
import type { Profile } from "../net/identity"

export const COLOR_NAME: Record<Color, string> = { red: "Red", yellow: "Yellow", green: "Green", blue: "Blue" }
/** A shape per colour, so colour is never the only signal. */
export const COLOR_SHAPE: Record<Color, string> = { red: "♥", yellow: "★", green: "♣", blue: "◆" }

const BLOCK_COLORS = ["red", "blue", "green", "yellow"]

/** The room code as alphabet blocks. */
export const CodeBlocks = ({ code, size = "big" }: { code: string; size?: "big" | "small" }) => (
	<span className={`blocks blocks-${size}`} role="img" aria-label={`Game code ${code.split("").join(" ")}`}>
		{Array.from({ length: CODE_LENGTH }, (_, i) => (
			<span key={i} className={`block c-${BLOCK_COLORS[i % 4]}`} aria-hidden="true">{code[i] ?? ""}</span>
		))}
	</span>
)

export const ProfileFields = ({ profile, onChange, nameRef }: {
	profile: Profile
	onChange: (p: Profile) => void
	nameRef?: React.Ref<HTMLInputElement>
}) => (
	<>
		<div className="avatars" role="radiogroup" aria-label="Pick your animal">
			{AVATARS.map(a => (
				<button
					key={a} type="button" role="radio" aria-checked={profile.avatar === a} className="avatar-pick"
					onClick={() => { playSound("tap"); onChange({ ...profile, avatar: a }) }}
				>{a}</button>
			))}
		</div>
		<label className="name-field">
			<span>Your name</span>
			<input
				ref={nameRef} value={profile.name} maxLength={MAX_NAME_LENGTH} autoComplete="off" autoCapitalize="words"
				enterKeyHint="done" placeholder="Type your name"
				onChange={e => onChange({ ...profile, name: e.target.value })}
			/>
		</label>
	</>
)

export const Sheet = ({ title, onClose, children, className = "" }: {
	title: string
	onClose?: () => void
	children: ReactNode
	className?: string
}) => {
	const ref = useRef<HTMLDivElement>(null)
	useEffect(() => {
		const before = document.activeElement as HTMLElement | null
		ref.current?.focus()
		return () => before?.focus?.()
	}, [])
	// On <body>, so a sheet opened from the top bar is not trapped under the dock.
	return createPortal(
		<div className="veil" onPointerDown={e => { if (e.target === e.currentTarget) onClose?.() }}>
			<div
				ref={ref} tabIndex={-1} className={`sheet ${className}`} role="dialog" aria-modal="true" aria-label={title}
				onKeyDown={e => { if (e.key === "Escape") onClose?.() }}
			>
				<div className="sheet-head">
					<h2>{title}</h2>
					{onClose && <button className="round" onClick={onClose} aria-label="Close">✕</button>}
				</div>
				{children}
			</div>
		</div>,
		document.body,
	)
}
