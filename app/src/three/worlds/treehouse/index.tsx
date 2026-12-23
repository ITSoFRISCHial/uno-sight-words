import { useFrame, useThree } from "@react-three/fiber"
import { useEffect, useMemo } from "react"
import type { World, WorldSceneProps } from "../types"
import { buildTreehouse } from "./build"

const Scene = ({ layout, quality, reducedMotion }: WorldSceneProps) => {
	const set = useMemo(() => buildTreehouse(layout, quality), [layout, quality])
	useEffect(() => () => set.dispose(), [set])
	const dpr = useThree(s => s.viewport.dpr)
	const moving = quality > 0 && !reducedMotion
	useFrame(({ clock }) => { set.update(moving ? clock.elapsedTime : 3, dpr) })
	return <primitive object={set.group} dispose={null} />
}

/** High in an old oak at golden hour: plank table, rope mat, lanterns, bunting, forest below. */
const treehouse: World = {
	id: "treehouse",
	background: "#d9a566",
	light: { direction: [-0.42, 1, -0.3], tint: "#fff6e6", shadow: "#1d0d04", shadowOpacity: 0.62 },
	Scene,
}
export default treehouse
