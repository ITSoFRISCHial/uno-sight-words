import { lazy, useEffect, useState, type ComponentType } from "react"
import { create } from "zustand"
import { isShowerEmoji, SHOWER_EMOJIS, type ShowerEmoji } from "../../shared/types"
import { setHapticsEnabled, setSoundEnabled } from "../audio"
import type { TableProps } from "./tableContract"

export type Settings = {
	mode: "auto" | "3d" | "2d"
	world: string
	sound: boolean
	haptics: boolean
	/** null follows the device's reduced-motion preference. */
	calm: boolean | null
	/** What a tap on another player showers them with. */
	emoji: ShowerEmoji
}

export type WorldMeta = { id: string; name: string; emoji: string }

// Globs, so the build works whether or not the 3D files exist yet, and Three.js stays out of the main bundle.
const metaModules = import.meta.glob<{ WORLDS: WorldMeta[] }>("../three/worlds/meta.ts", { eager: true })
export const WORLDS: WorldMeta[] = Object.values(metaModules)[0]?.WORLDS ?? []

const tableModules = import.meta.glob<{ default: ComponentType<TableProps> }>("../three/Table3D.tsx")
const load3D = Object.values(tableModules)[0]
export const Table3D = load3D ? lazy(load3D) : null

const hasWebGL2 = (() => {
	try {
		const gl = document.createElement("canvas").getContext("webgl2")
		gl?.getExtension("WEBGL_lose_context")?.loseContext()
		return !!gl
	} catch {
		return false
	}
})()
export const can3D = hasWebGL2 && Table3D !== null

const load = (): Settings => {
	const defaults: Settings = { mode: "auto", world: WORLDS[0]?.id ?? "treehouse", sound: true, haptics: true, calm: null, emoji: SHOWER_EMOJIS[0] }
	try {
		const saved = { ...defaults, ...(JSON.parse(localStorage.getItem("uno.settings") ?? "{}") as Partial<Settings>) }
		return isShowerEmoji(saved.emoji) ? saved : { ...saved, emoji: defaults.emoji }
	} catch {
		return defaults
	}
}

const apply = (s: Settings) => {
	setSoundEnabled(s.sound)
	setHapticsEnabled(s.haptics)
}

export const useSettings = create<Settings>(() => load())
apply(useSettings.getState())

export const setSettings = (patch: Partial<Settings>) => {
	useSettings.setState(patch)
	const s = useSettings.getState()
	apply(s)
	try { localStorage.setItem("uno.settings", JSON.stringify(s)) } catch { /* not remembered */ }
}

export const useMediaQuery = (query: string): boolean => {
	const [matches, setMatches] = useState(() => matchMedia(query).matches)
	useEffect(() => {
		const mq = matchMedia(query)
		const onChange = () => setMatches(mq.matches)
		onChange()
		mq.addEventListener("change", onChange)
		return () => mq.removeEventListener("change", onChange)
	}, [query])
	return matches
}

export const useReducedMotion = (): boolean => {
	const system = useMediaQuery("(prefers-reduced-motion: reduce)")
	const calm = useSettings(s => s.calm)
	return calm ?? system
}
