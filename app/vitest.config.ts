import { cloudflareTest } from "@cloudflare/vitest-pool-workers"
import { defineConfig } from "vitest/config"

export default defineConfig({
	test: {
		projects: [
			// Pure rules run in Node; Durable Objects run inside workerd.
			{ test: { name: "engine", include: ["test/engine*.test.ts"], environment: "node" } },
			{
				plugins: [
					// Configured here rather than from wrangler.jsonc, so tests need no built assets.
					cloudflareTest({
						main: "./worker/index.ts",
						miniflare: {
							compatibilityDate: "2026-08-01",
							durableObjects: {
								ROOM: { className: "Room", useSQLite: true },
								LOBBY: { className: "Lobby", useSQLite: true },
							},
						},
					}),
				],
				test: { name: "worker", include: ["test/worker*.test.ts"] },
			},
		],
	},
})
