import { useState } from "react"
import { playSound } from "../../audio"
import { sendGoldBorder, useRoom } from "../../net/store"
import { Sheet } from "../bits"
import { can3D, setSettings, useReducedMotion, useSettings, WORLDS } from "../settings"

const Toggle = ({ label, on, set }: { label: string; on: boolean; set: (on: boolean) => void }) => (
	<label className="switch wide">
		<span>{label}</span>
		<input type="checkbox" checked={on} onChange={e => { set(e.target.checked); playSound("tap") }} />
		<span className="track" aria-hidden="true" />
	</label>
)

export const SettingsButton = () => {
	const [open, setOpen] = useState(false)
	const s = useSettings()
	const goldBorder = useRoom(r => r.view?.goldBorder)
	const reduced = useReducedMotion()
	const is3D = can3D && (s.mode === "3d" || (s.mode === "auto" && !reduced))
	return (
		<>
			<button className="round" onClick={() => setOpen(true)} aria-label="Settings">⚙️</button>
			{open && (
				<Sheet title="Settings" onClose={() => setOpen(false)}>
					{can3D && (
						<div className="choices" role="radiogroup" aria-label="Table">
							<button role="radio" aria-checked={is3D} onClick={() => setSettings({ mode: "3d" })}>{is3D ? "✓ " : ""}3D table</button>
							<button role="radio" aria-checked={!is3D} onClick={() => setSettings({ mode: "2d" })}>{is3D ? "" : "✓ "}Flat table</button>
						</div>
					)}
					{is3D && WORLDS.length > 0 && (
						<div className="choices worlds" role="radiogroup" aria-label="World">
							{WORLDS.map(w => (
								<button key={w.id} role="radio" aria-checked={s.world === w.id} onClick={() => setSettings({ world: w.id })}>
									<span aria-hidden="true">{w.emoji}</span> {s.world === w.id ? "✓ " : ""}{w.name}
								</button>
							))}
						</div>
					)}
					<Toggle label="🔊 Sound" on={s.sound} set={sound => setSettings({ sound })} />
					<Toggle label="📳 Buzz" on={s.haptics} set={haptics => setSettings({ haptics })} />
					<Toggle label="🐢 Less movement" on={reduced} set={calm => setSettings({ calm })} />
					{goldBorder !== undefined && <Toggle label="✨ Gold cards for everyone" on={goldBorder} set={sendGoldBorder} />}
				</Sheet>
			)}
		</>
	)
}
