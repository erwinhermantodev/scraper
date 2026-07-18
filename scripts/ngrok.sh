#!/bin/bash
# Expose local server via Ngrok
# Usage: ./scripts/ngrok.sh [port]

PORT=${1:-3000}
echo "Starting Ngrok tunnel to localhost:$PORT..."
npx ngrok http $PORT --domain=$(ngrok api reserved-domains list 2>/dev/null | jq -r '.items[0].domain' 2>/dev/null || echo "")