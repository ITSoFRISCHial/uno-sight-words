import { DEFAULT_WORLD } from "./meta"
import type { World } from "./types"

/** Each world is its own chunk, fetched only when chosen. */
const LOADERS: Record<string, () => Promise<{ default: World }>> = {
	castle: () => import("./castle"),
	treehouse: () => import("./treehouse"),
	space: () => import("./space"),
}

const cache = new Map<string, Promise<World>>()

/** Unknown ids fall back to the default world. The promise is cached so React's `use` can read it. */
export const loadWorld = (id: string): Promise<World> => {
	const key = id in LOADERS ? id : DEFAULT_WORLD
	let p = cache.get(key)
	if (!p) {
		p = LOADERS[key]!().then(m => m.default)
		// A failed download may work next time.
		p.catch(() => cache.delete(key))
		cache.set(key, p)
	}
	return p
}
