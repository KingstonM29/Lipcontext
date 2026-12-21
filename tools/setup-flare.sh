#!/bin/bash
# Optional local speech reader. Never install the runtime into the Git tree.
set -euo pipefail
cd "$(dirname "$0")/.."
root="$HOME/Library/Application Support/Lipcontext/flare"
if [[ "$(uname -m)" != arm64 || "$(uname -s)" != Darwin ]]; then
    echo "FLARE setup currently targets Apple silicon Macs." >&2
    exit 1
fi
python=${PYTHON:-python3}
"$python" -c 'import sys; assert (3,11) <= sys.version_info[:2] <= (3,14), "Use Python 3.11 to 3.14"'
mkdir -p "$root"
if [[ ! -x "$root/env/bin/python" ]]; then "$python" -m venv "$root/env"; fi
"$root/env/bin/python" -m pip install --only-binary=:all: torch==2.16.0
sha=ceaaf364ab47cda05dddc05dc109752cede57c989d7f9481b765e29e227cbf25
url=https://huggingface.co/Anony94/FLARE-checkpoints/resolve/6187ad650dc1786a8efc8b6bfbee37bbf62c4b2e/exp_22_2_large/finetuned/checkpoints/checkpoint_last.pt
model="$root/flare-large.pt"
verify() { [[ -f "$1" ]] && [[ "$(shasum -a 256 < "$1" | cut -d' ' -f1)" == "$sha" ]]; }
if ! verify "$model"; then
    echo "Downloading 4.85 GB FLARE Large for local research use"
    curl -fL --retry 3 -o "$model.part" "$url"
    verify "$model.part" || { echo "FLARE checksum mismatch" >&2; exit 1; }
    mv "$model.part" "$model"
fi
echo ready | "$root/env/bin/python" -I tools/flare.py "$model" | grep -qxF '[]'
echo "FLARE Large passed the local model check."
