import { useCallback, useEffect, useState } from "react"
import { CODE_ALPHABET, CODE_LENGTH } from "../shared/types"
import { Home } from "./ui/screens/Home"
import { Room } from "./ui/screens/Room"

const codeFromPath = (): string | null => {
	const part = location.pathname.slice(1).replace(/\/$/, "").toUpperCase()
	return part.length === CODE_LENGTH && [...part].every(c => CODE_ALPHABET.includes(c)) ? part : null
}

export const App = () => {
	const [code, setCode] = useState(codeFromPath)

	useEffect(() => {
		const onPop = () => setCode(codeFromPath())
		addEventListener("popstate", onPop)
		return () => removeEventListener("popstate", onPop)
	}, [])

	// The query is kept so that ?mock survives navigation in development.
	const go = useCallback((next: string | null) => {
		history.pushState(null, "", `/${next ?? ""}${location.search}`)
		setCode(next)
		scrollTo(0, 0)
	}, [])
	const goHome = useCallback(() => go(null), [go])

	return code ? <Room key={code} code={code} goHome={goHome} /> : <Home go={go} />
}
