/** Finished worlds only. No three.js import here, so menus can list worlds without loading the 3D code. */
export type WorldMeta = { id: string; name: string; emoji: string }

export const WORLDS: WorldMeta[] = [
	{ id: "treehouse", name: "Cozy Treehouse", emoji: "🌳" },
	{ id: "castle", name: "Magic Castle", emoji: "🏰" },
	{ id: "space", name: "Outer Space", emoji: "🚀" },
]
export const DEFAULT_WORLD = "treehouse"
