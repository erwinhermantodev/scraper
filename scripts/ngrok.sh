#!/bin/bash
# Expose local server via Ngrok
# Usage: ./scripts/ngrok.sh [port]

PORT=${1:-3000}
echo "Starting Ngrok tunnel to localhost:$PORT..."
echo "Public URL will be shown below:"
ngrok http $PORT