import { useFrame, useThree } from "@react-three/fiber"
import { useEffect, useMemo } from "react"
import type { World, WorldSceneProps } from "../types"
import { buildCastle } from "./build"

/** The moment shown when nothing moves: the dragon is part way across the sky. */
const STILL = 3.4

const Scene = ({ layout, quality, reducedMotion }: WorldSceneProps) => {
	const set = useMemo(() => buildCastle(layout, quality), [layout, quality])
	useEffect(() => () => set.dispose(), [set])
	const dpr = useThree(s => s.viewport.dpr)
	const moving = quality > 0 && !reducedMotion
	useFrame(({ clock }) => { set.update(moving ? clock.elapsedTime + STILL : STILL, dpr) })
	return <primitive object={set.group} dispose={null} />
}

/** A castle balcony at dusk: royal table, fairy-tale towers, rose arches, floating candles, a small dragon. */
const castle: World = {
	id: "castle",
	background: "#6a539b",
	light: { direction: [-0.4, 1, -0.3], tint: "#fff5fa", shadow: "#1c0826", shadowOpacity: 0.62 },
	Scene,
}
export default castle
