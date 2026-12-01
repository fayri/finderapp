#!/bin/sh
# Matcher + MCP on 127.0.0.1:8001 (reached through the site's rewrites), site on $PORT.
cd /app/backend && /venv/bin/uvicorn server:app --host 127.0.0.1 --port 8001 --workers 1 &
cd /app && exec node server.js
