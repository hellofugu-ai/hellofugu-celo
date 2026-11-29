#!/usr/bin/env bash
# Writes the ABIs the apps use to chains/abi/ (run after changing a contract interface).
set -euo pipefail
cd "$(dirname "$0")/.."
for c in MindRegistry Credits; do
  forge inspect "src/$c.sol:$c" abi --json > "../chains/abi/$c.json"
done
echo "ABIs written to chains/abi/"
