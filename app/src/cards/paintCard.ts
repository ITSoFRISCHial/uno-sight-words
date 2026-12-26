import type { Card, CardColor } from "../../shared/types"
import { displayWord } from "../../shared/words"

/**
 * One painter draws every card face, for both the 3D textures and the 2D mode.
 * The word is measured, never guessed, so it can't be cut off.
 */
export const CARD_RATIO = 1.5
export const WORD_FONT = "Andika"
export const UI_FONT = "Fredoka"

export const CARD_COLORS: Record<CardColor, { base: string; light: string; dark: string; ink: string }> = {
	red: { base: "#d92b35", light: "#ff6b62", dark: "#8f1420", ink: "#8f1420" },
	yellow: { base: "#f7b500", light: "#ffd84a", dark: "#a86400", ink: "#6b3f00" },
	green: { base: "#1f9a4c", light: "#5fd07d", dark: "#0c5a2a", ink: "#0c5a2a" },
	blue: { base: "#1f6fd6", light: "#5fa8ff", dark: "#0d3d82", ink: "#0d3d82" },
	black: { base: "#2b2540", light: "#4b4270", dark: "#14101f", ink: "#14101f" },
}

export const loadCardFonts = async (): Promise<void> => {
	await Promise.all([
		document.fonts.load(`700 64px "${WORD_FONT}"`),
		document.fonts.load(`600 64px "${UI_FONT}"`),
	])
}

const roundRect = (c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
	c.beginPath()
	c.roundRect(x, y, w, h, r)
}

/** Largest font size, up to `max`, at which the text's real ink fits in the box. */
export const fitText = (
	c: CanvasRenderingContext2D, text: string, font: string, weight: number,
	maxWidth: number, maxHeight: number, max: number,
): { size: number; width: number; ascent: number; descent: number } => {
	const probe = 200
	c.font = `${weight} ${probe}px "${font}", sans-serif`
	const m = c.measureText(text)
	const width = m.actualBoundingBoxLeft + m.actualBoundingBoxRight
	const height = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent
	const size = Math.min(max, probe * maxWidth / width, probe * maxHeight / height)
	const k = size / probe
	return { size, width: width * k, ascent: m.actualBoundingBoxAscent * k, descent: m.actualBoundingBoxDescent * k }
}

const drawCentred = (
	c: CanvasRenderingContext2D, text: string, font: string, weight: number,
	cx: number, cy: number, w: number, h: number, max: number, fill: string,
) => {
	const fit = fitText(c, text, font, weight, w, h, max)
	c.font = `${weight} ${fit.size}px "${font}", sans-serif`
	c.textAlign = "left"
	c.textBaseline = "alphabetic"
	const left = c.measureText(text).actualBoundingBoxLeft
	c.fillStyle = fill
	c.fillText(text, cx - fit.width / 2 + left, cy + (fit.ascent - fit.descent) / 2)
}

const paintSymbol = (c: CanvasRenderingContext2D, card: Card, cx: number, cy: number, s: number, ink: string) => {
	c.save()
	c.translate(cx, cy)
	c.lineCap = "round"
	c.lineJoin = "round"
	c.strokeStyle = ink
	c.fillStyle = ink
	c.lineWidth = s * 0.13
	switch (card.type) {
		case "block":
			c.beginPath()
			c.arc(0, 0, s * 0.4, 0, Math.PI * 2)
			c.moveTo(-s * 0.28, s * 0.28)
			c.lineTo(s * 0.28, -s * 0.28)
			c.stroke()
			break
		case "reverse":
			for (const flip of [0, Math.PI]) {
				c.save()
				c.rotate(flip)
				c.beginPath()
				c.moveTo(-s * 0.36, -s * 0.02)
				c.quadraticCurveTo(-s * 0.36, -s * 0.24, -s * 0.12, -s * 0.24)
				c.lineTo(s * 0.18, -s * 0.24)
				c.stroke()
				c.beginPath()
				c.moveTo(s * 0.14, -s * 0.44)
				c.lineTo(s * 0.42, -s * 0.24)
				c.lineTo(s * 0.14, -s * 0.04)
				c.closePath()
				c.fill()
				c.restore()
			}
			break
		case "change-color":
		case "buy-4": {
			const colors: CardColor[] = ["red", "blue", "yellow", "green"]
			colors.forEach((color, i) => {
				c.beginPath()
				c.moveTo(0, 0)
				c.arc(0, 0, s * 0.46, (i * Math.PI) / 2 + Math.PI, (i * Math.PI) / 2 + Math.PI * 1.5)
				c.closePath()
				c.fillStyle = CARD_COLORS[color].base
				c.fill()
			})
			break
		}
	}
	c.restore()
}

type Stops = [offset: number, color: string][]
const GOLD_EDGE = "#6e4204"
const GOLD_SHINE: Stops = [
	[0, "#fff3b0"], [0.12, "#f3c23c"], [0.28, "#b87a10"], [0.42, "#ffe58a"], [0.5, "#fffbe0"],
	[0.58, "#ffd659"], [0.74, "#a96c0a"], [0.88, "#f6c945"], [1, "#fff0a6"],
]
// Darker than the outer band, so the fine line still shows against the cream.
const GOLD_LINE: Stops = [[0, "#d79a1c"], [0.3, "#a96c0a"], [0.5, "#f0c040"], [0.7, "#a96c0a"], [1, "#d79a1c"]]

/** Shiny gold double line around the cream panel: a dark-edged band on its rim and a fine line inside. */
const paintGoldBorder = (
	c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, cardWidth: number,
) => {
	const gold = (stops: Stops) => {
		const g = c.createLinearGradient(x, y, x + w, y + h)
		for (const [offset, color] of stops) g.addColorStop(offset, color)
		return g
	}
	const ring = (inset: number, lineWidth: number, style: string | CanvasGradient) => {
		roundRect(c, x + inset, y + inset, w - inset * 2, h - inset * 2, r - inset)
		c.lineWidth = lineWidth
		c.strokeStyle = style
		c.stroke()
	}
	ring(0, cardWidth * 0.028, GOLD_EDGE)
	ring(0, cardWidth * 0.018, gold(GOLD_SHINE))
	ring(cardWidth * 0.033, cardWidth * 0.009, gold(GOLD_LINE))
}

const LABEL: Partial<Record<Card["type"], string>> = {
	block: "Skip", reverse: "Reverse", "buy-2": "+2", "buy-4": "+4", "change-color": "Wild",
}

/** Text shown on a card; also use it for aria-labels. */
export const cardLabel = (card: Card): string => (card.word ? displayWord(card.word) : LABEL[card.type] ?? card.type)

/** Paints a face filling w x h (h should be w * CARD_RATIO). Corners outside the radius stay transparent. */
export const paintCardFace = (
	c: CanvasRenderingContext2D, card: Card, w: number, h: number, goldBorder = true,
): void => {
	const p = CARD_COLORS[card.chosenColor ?? card.color]
	const label = cardLabel(card)
	c.clearRect(0, 0, w, h)
	roundRect(c, 0, 0, w, h, w * 0.1)
	c.fillStyle = "#fffdf6"
	c.fill()
	const m = w * 0.035
	roundRect(c, m, m, w - m * 2, h - m * 2, w * 0.075)
	const g = c.createLinearGradient(0, 0, w, h)
	g.addColorStop(0, p.light)
	g.addColorStop(0.45, p.base)
	g.addColorStop(1, p.dark)
	c.fillStyle = g
	c.fill()

	// Cream panel spanning nearly the full width: longest possible line, dark ink on light.
	const px = w * 0.065
	const ph = h * 0.46
	roundRect(c, px, (h - ph) / 2, w - px * 2, ph, w * 0.12)
	c.fillStyle = "#fffdf6"
	c.fill()
	if (goldBorder) paintGoldBorder(c, px, (h - ph) / 2, w - px * 2, ph, w * 0.12, w)

	// With the border, everything below is a little smaller to stay clear of its inner line.
	const wordWidth = w * (goldBorder ? 0.7 : 0.75)
	if (card.word) {
		drawCentred(c, label, WORD_FONT, 700, w / 2, h / 2, wordWidth, ph * 0.6, w * 0.42, p.ink)
	} else if (card.type === "buy-2") {
		drawCentred(c, "+2", UI_FONT, 600, w / 2, h / 2, w * 0.66, ph * 0.62, w * 0.5, p.ink)
	} else if (card.type === "buy-4") {
		paintSymbol(c, card, w / 2, h / 2, w * (goldBorder ? 0.58 : 0.68), p.ink)
		c.save()
		c.shadowColor = "rgba(0,0,0,.55)"
		c.shadowBlur = w * 0.03
		drawCentred(c, "+4", UI_FONT, 600, w / 2, h / 2, w * 0.5, ph * 0.5, w * 0.36, "#ffffff")
		c.restore()
	} else {
		paintSymbol(c, card, w / 2, h / 2, w * (goldBorder ? 0.58 : 0.66), p.ink)
	}

	// Corner index is what shows when cards overlap in a fan, so it gets as much room as possible.
	const corner = () => drawCornerLabel(c, label, w, h)
	corner()
	c.save()
	c.translate(w, h)
	c.rotate(Math.PI)
	corner()
	c.restore()
}

const drawCornerLabel = (c: CanvasRenderingContext2D, label: string, w: number, h: number) => {
	const fit = fitText(c, label, WORD_FONT, 700, w * 0.8, h * 0.11, w * 0.2)
	c.font = `700 ${fit.size}px "${WORD_FONT}", sans-serif`
	c.textAlign = "left"
	c.textBaseline = "alphabetic"
	c.lineWidth = fit.size * 0.16
	c.lineJoin = "round"
	c.strokeStyle = "rgba(0,0,0,.45)"
	c.fillStyle = "#ffffff"
	const x = w * 0.095 + c.measureText(label).actualBoundingBoxLeft
	const y = h * 0.135 + (fit.ascent - fit.descent) / 2
	c.strokeText(label, x, y)
	c.fillText(label, x, y)
}

export const paintCardBack = (c: CanvasRenderingContext2D, w: number, h: number): void => {
	c.clearRect(0, 0, w, h)
	roundRect(c, 0, 0, w, h, w * 0.1)
	c.fillStyle = "#fffdf6"
	c.fill()
	const m = w * 0.045
	roundRect(c, m, m, w - m * 2, h - m * 2, w * 0.07)
	const g = c.createLinearGradient(0, 0, w, h)
	g.addColorStop(0, "#5b3fa8")
	g.addColorStop(1, "#2a1a5e")
	c.fillStyle = g
	c.fill()
	c.save()
	c.clip()
	c.fillStyle = "rgba(255,255,255,.1)"
	for (let y = 0; y < 9; y++) for (let x = 0; x < 6; x++) {
		c.beginPath()
		c.arc((x + (y % 2) / 2) * w * 0.2, y * h * 0.13, w * 0.025, 0, Math.PI * 2)
		c.fill()
	}
	c.restore()
	c.save()
	c.translate(w / 2, h / 2)
	c.rotate(-0.32)
	c.beginPath()
	c.ellipse(0, 0, w * 0.4, w * 0.25, 0, 0, Math.PI * 2)
	c.fillStyle = "#ffcf3f"
	c.fill()
	drawCentred(c, "UNO", UI_FONT, 600, 0, 0, w * 0.6, w * 0.27, w * 0.4, "#2a1a5e")
	c.restore()
}
