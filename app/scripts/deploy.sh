#!/bin/bash
# Deploys the current commit from a clean checkout, so uncommitted work never ships.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
tmp=$(mktemp -d)
trap 'git worktree remove --force "$tmp/wt" 2>/dev/null || true' EXIT
git worktree add -q --detach "$tmp/wt" HEAD
cp -Rc app/node_modules "$tmp/wt/app/node_modules" 2>/dev/null || cp -R app/node_modules "$tmp/wt/app/node_modules"
cd "$tmp/wt/app"
npm test & tests=$!
npm run build
wait $tests
npx wrangler deploy
