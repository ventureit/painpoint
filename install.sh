#!/bin/bash
# One-time setup: registers the local helper with Chrome. Usage: ./install.sh [--uninstall]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
NAME=com.painpoint.helper
DEST="${PAINPOINT_HOSTS_DIR:-$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts}"
if [ "${1:-}" = "--uninstall" ]; then rm -f "${DEST:?}/${NAME:?}.json"; echo "Helper removed."; exit; fi
[ "$(uname)" = Darwin ] || { echo "This version only supports macOS."; exit 1; }
NODE="$(command -v node)" || { echo "Install Node.js first: https://nodejs.org"; exit 1; }
CLAUDE="$(command -v claude)" || { echo "Install Claude Code first: https://claude.com/claude-code"; exit 1; }
mkdir -p "$DEST"
# Chrome starts the helper without your shell's PATH, so record full paths.
printf '#!/bin/bash\nexec "%s" "%s/host/host.js"\n' "$NODE" "$ROOT" > "$ROOT/host/run.sh"
chmod +x "$ROOT/host/run.sh"
"$NODE" -e '
const fs = require("fs"), [root, dest, name, claude] = process.argv.slice(1);
fs.writeFileSync(root + "/host/config.json", JSON.stringify({ claude }));
fs.writeFileSync(dest + "/" + name + ".json", JSON.stringify({ name, description: "Painpoint helper",
  path: root + "/host/run.sh", type: "stdio",
  allowed_origins: ["chrome-extension://" + fs.readFileSync(root + "/host/extension-id", "utf8").trim() + "/"] }, null, 2));
' "$ROOT" "$DEST" "$NAME" "$CLAUDE"
echo "Helper ready. If you haven't yet: open chrome://extensions, turn on Developer mode,"
echo "choose Load unpacked, and pick: $ROOT/extension"
