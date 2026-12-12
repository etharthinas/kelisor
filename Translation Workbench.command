#!/bin/bash
# Double-click in Finder to start the translation workbench and open it in the browser.
# Optional ESV: put your api.esv.org key in site/tools/.esv-key (gitignored).
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
# Follow symlinks (e.g. a link on the Desktop) back to the repo.
SELF="$0"
while [ -L "$SELF" ]; do
  T="$(readlink "$SELF")"
  case "$T" in /*) SELF="$T" ;; *) SELF="$(dirname "$SELF")/$T" ;; esac
done
cd "$(dirname "$SELF")/site" || { echo "Can't find the Kelisor repo next to $SELF"; read -r; exit 1; }
URL="http://localhost:${PORT:-4802}"

if curl -s -o /dev/null "$URL/api/books"; then open "$URL"; exit 0; fi   # already running
if [ -z "$ESV_API_KEY" ] && [ -f tools/.esv-key ]; then export ESV_API_KEY="$(tr -d '[:space:]' < tools/.esv-key)"; fi

(for _ in $(seq 60); do curl -s -o /dev/null "$URL/api/books" && exec open "$URL"; sleep 1; done) &
echo "Close this window (or press Ctrl-C) to stop the workbench."
exec node tools/translate-server.mjs
