import { useFrame, useThree } from "@react-three/fiber"
import { useEffect, useMemo } from "react"
import type { World, WorldSceneProps } from "../types"
import { buildSpace } from "./build"

const Scene = ({ layout, quality, reducedMotion }: WorldSceneProps) => {
	const set = useMemo(() => buildSpace(layout, quality), [layout, quality])
	useEffect(() => () => set.dispose(), [set])
	const dpr = useThree(s => s.viewport.dpr)
	const moving = quality > 0 && !reducedMotion
	useFrame(({ clock }) => { set.update(moving ? clock.elapsedTime : 3, dpr) })
	return <primitive object={set.group} dispose={null} />
}

/** A moon-base deck under a storybook sky: planets, a nebula, a waving astronaut and a friendly alien. */
const space: World = {
	id: "space",
	background: "#2a2358",
	light: { direction: [-0.42, 1, -0.3], tint: "#f8f5ff", shadow: "#08041c", shadowOpacity: 0.6 },
	Scene,
}
export default space
