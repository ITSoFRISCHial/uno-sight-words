import "@fontsource/andika/latin-400.css"
import "@fontsource/andika/latin-700.css"
import "@fontsource/fredoka/latin-500.css"
import "@fontsource/fredoka/latin-600.css"
import "@fontsource/fredoka/latin-700.css"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { App } from "./App"
import { loadCardFonts } from "./cards/paintCard"
import "./styles/base.css"
import "./styles/game.css"

// iOS ignores user-scalable=no; stop pinch and double-tap zoom ourselves.
document.addEventListener("gesturestart", e => e.preventDefault())

// Cards are painted onto canvases, so wait (briefly) for the fonts.
void Promise.race([loadCardFonts().catch(() => {}), new Promise(r => setTimeout(r, 3000))]).then(() => {
	createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>)
})
