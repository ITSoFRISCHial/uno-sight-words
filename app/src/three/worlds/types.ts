import type { ComponentType } from "react"
import type { CardLight } from "../cardGraphics"
import type { TableLayout } from "../layout"

/** 0 still and cheapest, 1 light motion, 2 everything. Drops automatically when frames are slow. */
export type Quality = 0 | 1 | 2

export type WorldSceneProps = {
	/**
	 * Where things are. Compose scenery against `layout.home` (see `project`/`unproject` in ../layout.ts),
	 * so the picture works in portrait and landscape. The object changes when the hand grows; rebuild
	 * only when `home`, `table` or `insets` really change.
	 */
	layout: TableLayout
	quality: Quality
	/** No ambient animation at all when true. */
	reducedMotion: boolean
}

/**
 * A place to play in. To add one:
 *   1. create src/three/worlds/<id>/index.tsx whose default export is a World;
 *   2. add its loader to worlds/index.ts and, once it is finished, its entry to worlds/meta.ts.
 *
 * Rules for Scene:
 *   - The table top is the plane y = 0, roughly an ellipse of layout.table.rx by .rz centred on z = layout.table.cz.
 *     Cards land around (PILE_X, 0) and the deck stands at (DECK_X, 0): draw a calm landing surface there.
 *     Keep anything on the table below y = 0.01 inside that area; the engine draws shadows at about 0.012.
 *   - Don't move the camera, change the projection, or add real-time shadows (cards carry their own).
 *   - Cards are lit by `light` alone, not by lights in the scene. Lights you add affect only your own meshes.
 *   - Colours are shown as authored (no tone mapping). Stay darker, softer and less saturated than the cards.
 *   - Animate in useFrame using state.clock.elapsedTime, only when quality > 0 and !reducedMotion.
 *   - Dispose the geometries, materials and textures you create.
 */
export type World = {
	id: string
	/** Clear colour behind everything. */
	background: string
	light: CardLight
	Scene: ComponentType<WorldSceneProps>
}
