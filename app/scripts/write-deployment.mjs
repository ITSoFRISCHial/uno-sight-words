import { execSync } from "node:child_process"
import { writeFileSync } from "node:fs"
const commit = process.env.WORKERS_CI_COMMIT_SHA || execSync("git rev-parse HEAD").toString().trim()
writeFileSync("dist/client/deployment.json", JSON.stringify({ commit, builtAt: new Date().toISOString() }) + "\n")
