import { useLayoutEffect, useRef } from "react"
import type { Card, CardColor } from "../../shared/types"
import { CARD_RATIO, paintCardBack, paintCardFace, UI_FONT, WORD_FONT } from "../cards/paintCard"

const cache = new Map<string, HTMLCanvasElement>()

const painted = (card: Card | null, w: number, goldBorder: boolean): HTMLCanvasElement => {
	const key = card ? `${card.type}|${card.chosenColor ?? card.color}|${card.word ?? ""}|${goldBorder}|${w}` : `back|${w}`
	const hit = cache.get(key)
	if (hit) return hit
	const canvas = document.createElement("canvas")
	canvas.width = w
	canvas.height = Math.round(w * CARD_RATIO)
	const c = canvas.getContext("2d")!
	if (card) paintCardFace(c, card, canvas.width, canvas.height, goldBorder)
	else paintCardBack(c, canvas.width, canvas.height)
	// Never keep a picture painted with a fallback font.
	if (document.fonts.check(`700 20px "${WORD_FONT}"`) && document.fonts.check(`600 20px "${UI_FONT}"`)) {
		if (cache.size > 300) cache.clear()
		cache.set(key, canvas)
	}
	return canvas
}

/** A card face (or the back when `card` is null), sharp at the screen's pixel density. */
export const CardImage = ({ card, width, goldBorder = true }: { card: Card | null; width: number; goldBorder?: boolean }) => {
	const ref = useRef<HTMLCanvasElement>(null)
	const px = Math.round(width * Math.min(3, window.devicePixelRatio || 1))
	const type = card?.type, color: CardColor | undefined = card?.chosenColor ?? card?.color, word = card?.word
	useLayoutEffect(() => {
		const canvas = ref.current
		if (!canvas || px <= 0) return
		const source = painted(card, px, goldBorder)
		canvas.width = source.width
		canvas.height = source.height
		canvas.getContext("2d")!.drawImage(source, 0, 0)
	}, [type, color, word, px, goldBorder]) // eslint-disable-line react-hooks/exhaustive-deps
	return <canvas ref={ref} className="card-image" style={{ width, height: width * CARD_RATIO }} aria-hidden="true" />
}
