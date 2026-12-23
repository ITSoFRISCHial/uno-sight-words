import react from "@vitejs/plugin-react"
import { fileURLToPath } from "node:url"
import { defineConfig } from "vite"

/** 3D harness only: `npx vite --config src/three/dev/vite.config.ts`. Never part of the production build. */
export default defineConfig({
	root: fileURLToPath(new URL(".", import.meta.url)),
	cacheDir: "/tmp/uno-three-dev-vite",
	plugins: [react()],
	server: { port: 4313, strictPort: true, fs: { allow: [fileURLToPath(new URL("../../..", import.meta.url))] } },
	build: { outDir: "/tmp/uno-three-dev-build", emptyOutDir: true },
})
