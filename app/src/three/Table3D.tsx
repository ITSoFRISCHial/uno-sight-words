import { Canvas, useThree } from "@react-three/fiber"
import { type ReactElement, Suspense, use, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { PerspectiveCamera } from "three"
import { loadCardFonts } from "../cards/paintCard"
import type { TableProps } from "../ui/tableContract"
import { computeLayout, opponentsOf, type TableLayout } from "./layout"
import { Stage } from "./stage"
import { loadWorld } from "./worlds"
import type { Quality } from "./worlds/types"

export { seatScreenPositions, type SeatScreen } from "./layout"

const DPR: Record<Quality, number> = { 0: 1.5, 1: 1.75, 2: 2 }
/** Card words are painted into textures, so the fonts must be there first. */
let fonts: Promise<void> | null = null
const cardFonts = () => (fonts ??= loadCardFonts().catch(() => {}))

const startQuality = (): Quality => {
	const cores = navigator.hardwareConcurrency ?? 4
	return cores <= 4 ? 1 : 2
}

/** Pauses while the tab is hidden, runs at full rate while cards move, and at half rate for ambient motion. */
const Driver = ({ stage, calm, quality, onSlow }: { stage: Stage; calm: boolean; quality: Quality; onSlow: () => void }) => {
	const get = useThree(s => s.get)
	const slow = useRef(onSlow)
	slow.current = onSlow
	useEffect(() => {
		let raf = 0, last = 0, drawn = 0, awake = true, over = 0, seen = 0
		const frame = (ms: number) => {
			raf = requestAnimationFrame(frame)
			const gap = ms - last
			last = ms
			// A covered window can get about one frame a second: show the current state instead of falling behind.
			if (gap > 700) stage.reset(undefined, true)
			// Judge speed only on consecutive busy frames; ignore pauses such as a tab switch.
			if (awake && gap < 250) {
				seen++
				if (gap > 24) over++
				if (seen >= 120) {
					if (over > 60) slow.current()
					seen = over = 0
				}
			}
			if (!awake) {
				if (calm) return
				if (ms - drawn < 31) return
			}
			const dt = Math.min(0.05, (ms - drawn) / 1000)
			drawn = ms
			awake = stage.update(dt)
			get().advance(ms / 1000)
		}
		const start = () => { cancelAnimationFrame(raf); last = drawn = performance.now(); awake = true; seen = over = 0; raf = requestAnimationFrame(frame) }
		const visibility = () => {
			if (document.hidden) cancelAnimationFrame(raf)
			else { stage.reset(); start() }
		}
		stage.wake = () => { awake = true }
		document.addEventListener("visibilitychange", visibility)
		if (!document.hidden) start()
		return () => {
			cancelAnimationFrame(raf)
			document.removeEventListener("visibilitychange", visibility)
			stage.wake = () => {}
		}
	}, [stage, calm, get, quality])
	return null
}

const Scene = ({ quality, onSlow, ...props }: TableProps & { quality: Quality; onSlow: () => void }) => {
	const world = use(loadWorld(props.worldId))
	use(cardFonts())
	const gl = useThree(s => s.gl)
	const camera = useThree(s => s.camera) as PerspectiveCamera
	const { width, height } = useThree(s => s.size)
	const [stage, setStage] = useState<Stage | null>(null)
	const latest = useRef(props)
	latest.current = props

	useLayoutEffect(() => {
		const s = new Stage(camera, Math.min(8, gl.capabilities.getMaxAnisotropy()))
		s.setProps(latest.current, width, height)
		const off = s.attach(gl.domElement)
		const unsubscribe = latest.current.subscribe((events, view) => s.onEvents(events, view))
		setStage(s)
		return () => { unsubscribe(); off(); s.dispose(); setStage(null) }
	// eslint-disable-next-line react-hooks/exhaustive-deps -- size changes go through setProps below
	}, [camera, gl, props.subscribe])

	useLayoutEffect(() => { stage?.setLight(world.light) }, [stage, world])
	useLayoutEffect(() => { stage?.setProps(props, width, height) })

	const others = opponentsOf(props.view).length
	const { top, bottom, side } = props.insets
	// The world is composed for a normal hand and does not follow every draw.
	const layout: TableLayout = useMemo(() => computeLayout(width, height, { top, bottom, side: side ?? 0 }, 7, others), [width, height, top, bottom, side, others])
	if (!stage) return null
	return (
		<>
			<color attach="background" args={[world.background]} />
			<world.Scene layout={layout} quality={quality} reducedMotion={props.reducedMotion} />
			<primitive object={stage.root} dispose={null} />
			<Driver stage={stage} calm={quality === 0 || props.reducedMotion} quality={quality} onSlow={onSlow} />
		</>
	)
}

/** Throws during render when WebGL is unavailable, so an error boundary can switch to the 2D table. */
const Table3D = (props: TableProps): ReactElement => {
	const [quality, setQuality] = useState<Quality>(startQuality)
	const [generation, setGeneration] = useState(0)
	const [failed, setFailed] = useState(false)
	const camera = useMemo(() => Object.assign(new PerspectiveCamera(), { manual: true }), [])
	const watch = useRef<(() => void) | null>(null)
	useEffect(() => () => watch.current?.(), [])
	if (failed) throw new Error("webgl-lost")
	return (
		<div style={{ position: "absolute", inset: 0, overflow: "hidden", background: "#3b2415" }}>
			<Canvas
				key={generation}
				flat
				frameloop="never"
				camera={camera}
				dpr={[1, DPR[quality]]}
				gl={{ antialias: true, alpha: false, stencil: false, powerPreference: "high-performance" }}
				style={{ touchAction: "none", userSelect: "none", WebkitUserSelect: "none" }}
				onContextMenu={e => e.preventDefault()}
				onCreated={({ gl }) => {
					const el = gl.domElement
					let timer = 0
					// The browser usually restores the context itself; if not, start a fresh canvas, then give up.
					const lost = (e: Event) => {
						e.preventDefault()
						timer = window.setTimeout(() => {
							if (generation >= 2) setFailed(true)
							else setGeneration(g => g + 1)
						}, 3000)
					}
					const restored = () => { clearTimeout(timer) }
					el.addEventListener("webglcontextlost", lost)
					el.addEventListener("webglcontextrestored", restored)
					watch.current?.()
					watch.current = () => {
						clearTimeout(timer)
						el.removeEventListener("webglcontextlost", lost)
						el.removeEventListener("webglcontextrestored", restored)
					}
				}}
			>
				<Suspense fallback={null}>
					<Scene {...props} quality={quality} onSlow={() => setQuality(q => (q > 0 ? (q - 1) as Quality : q))} />
				</Suspense>
			</Canvas>
		</div>
	)
}

export default Table3D
