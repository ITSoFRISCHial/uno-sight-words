import { useFrame, useThree } from "@react-three/fiber"
import { useEffect, useMemo } from "react"
import type { World, WorldSceneProps } from "../types"
import { buildReef } from "./build"

const Scene = ({ layout, quality, reducedMotion }: WorldSceneProps) => {
	const reef = useMemo(() => buildReef(layout, quality), [layout, quality])
	useEffect(() => () => reef.dispose(), [reef])
	const dpr = useThree(s => s.viewport.dpr)
	const moving = quality > 0 && !reducedMotion
	useFrame(({ clock }) => { reef.update(moving ? clock.elapsedTime : 3, dpr) })
	return <primitive object={reef.group} dispose={null} />
}

/** A sunny shallow reef: a sandy stone table, swaying kelp, coral gardens, fish and a turtle. */
const underwater: World = {
	id: "underwater",
	background: "#4fb4c2",
	light: { direction: [-0.38, 1, -0.3], tint: "#f8feff", shadow: "#04202e", shadowOpacity: 0.58 },
	Scene,
}
export default underwater
