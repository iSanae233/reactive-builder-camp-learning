#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [ ! -d lib/reactive-lib-omni/src ]; then
  git clone https://github.com/Reactive-Network/reactive-lib-omni lib/reactive-lib-omni
  git -C lib/reactive-lib-omni checkout 3ade0dcf1d27e67e5783ef807e73a1b9e0c0cce8
fi
