#!/usr/bin/env bash
# Container entrypoint on Render: migrate the database, then run the API and the worker side by side.
# If either process dies, the container exits so Render restarts it (never half-running).
set -euo pipefail

# Render tells us which port to listen on via $PORT.
export API_PORT="${PORT:-${API_PORT:-4000}}"

echo "Applying database migrations…"
(cd /repo/packages/db && ./node_modules/.bin/prisma migrate deploy)

node /repo/apps/api/dist/main.js &
API_PID=$!
node /repo/apps/worker/dist/main.js &
WORKER_PID=$!

# Forward shutdown signals (deploys/restarts) so both finish their current work gracefully.
trap 'kill -TERM "$API_PID" "$WORKER_PID" 2>/dev/null || true' TERM INT

set +e
wait -n "$API_PID" "$WORKER_PID"
STATUS=$?
echo "A process exited (status $STATUS); stopping the other one."
kill -TERM "$API_PID" "$WORKER_PID" 2>/dev/null
wait
exit "$STATUS"
