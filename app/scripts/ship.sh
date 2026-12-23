#!/bin/bash
# Push, deploy and check production in one command. Prints one line; everything else goes to a log.
# It never stages, commits or rolls back.
set -uo pipefail

url=https://uno.jeremyfrisch.org
rollback="cd app && npx wrangler rollback --name uno-sight-words"

refuse() { echo "SHIP REFUSED: $*. Nothing was pushed or deployed."; exit 1; }

cd "$(dirname "$0")/.." || exit 1
branch=$(git symbolic-ref --short -q HEAD)
[ "$branch" = cloudflare ] || refuse "on '${branch:-detached HEAD}', not 'cloudflare'"
[ -z "$(git status --porcelain)" ] || refuse "working tree is not clean (see git status)"
[ -d node_modules ] || refuse "app/node_modules is missing (run npm ci)"
git fetch -q origin cloudflare 2>/dev/null || refuse "could not fetch origin/cloudflare"
git merge-base --is-ancestor FETCH_HEAD HEAD || refuse "behind origin/cloudflare (pull first)"

commit=$(git rev-parse HEAD)
short=$(git rev-parse --short HEAD)
log="${TMPDIR:-/tmp}"
log="${log%/}/uno-ship-$short-$(date +%H%M%S).log"
: > "$log"

live_commit() { curl -fsS --max-time 10 "$url/deployment.json?t=$RANDOM" 2>/dev/null | sed -n 's/.*"commit":"\([0-9a-f]*\)".*/\1/p'; }
before=$(live_commit)

fail() { # step, state of production
	echo "SHIP FAILED at $1 ($short). Production: $2."
	tail -n 15 "$log"
	echo "Log: $log"
	case $2 in unchanged*) ;; *) echo "Not rolled back. To roll back: $rollback" ;; esac
	exit 1
}

# The new commit is live, and every script and stylesheet the page names is served as one.
serving() {
	[ "$(live_commit)" = "$commit" ] || return 1
	local assets asset type
	assets=$(curl -fsS --max-time 10 "$url/" | grep -oE '/assets/[^"]+\.(js|css)') || return 1
	for asset in $assets; do
		type=$(curl -fsS --max-time 20 -o /dev/null -w '%{content_type}' "$url$asset") || return 1
		case $type in *javascript*|text/css*) ;; *) echo "$asset served as $type"; return 1 ;; esac
	done
}

git push origin HEAD:cloudflare >>"$log" 2>&1 || fail push unchanged

if ! npm run deploy >>"$log" 2>&1; then
	now=$(live_commit)
	if grep -q "Current Version ID" "$log" || { [ "$now" = "$commit" ] && [ "$before" != "$commit" ]; }; then fail deploy CHANGED
	elif [ -n "$now" ] && [ "$now" = "$before" ]; then fail deploy unchanged
	else fail deploy "UNKNOWN (check $url/deployment.json)"
	fi
fi
version=$(sed -n 's/.*Current Version ID: *\([0-9a-f-]*\).*/\1/p' "$log" | tail -n 1)

ok=0
for _ in $(seq 1 30); do
	if serving >>"$log" 2>&1; then ok=$((ok + 1)); else ok=0; fi
	[ $ok -ge 3 ] && break
	sleep 3
done
[ $ok -ge 3 ] || fail "waiting for the new version" "CHANGED (deployed, but not confirmed serving)"

node scripts/smoke.mjs "$url" >>"$log" 2>&1 || fail "smoke test" CHANGED

echo "SHIPPED $short, Worker version ${version:-unknown}, $url, smoke passed. Log: $log"
