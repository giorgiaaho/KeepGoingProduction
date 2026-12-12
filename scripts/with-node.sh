#!/usr/bin/env bash
set -euo pipefail

if [ -d "$HOME/.local/node/bin" ]; then
  export PATH="$HOME/.local/node/bin:$PATH"
fi

exec "$@"
