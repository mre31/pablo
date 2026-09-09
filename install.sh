#!/usr/bin/env bash
set -euo pipefail

repo="mre31/pablo"
install_dir="${PABLO_INSTALL_DIR:-${HOME}/.local/bin}"
mkdir -p "$install_dir"

asset="pablo-linux-x64"
url="https://github.com/${repo}/releases/latest/download/${asset}"
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT

echo "Downloading Pablo..."
curl --fail --location --retry 3 "$url" --output "$tmp"
install -m 755 "$tmp" "${install_dir}/pablo"

case ":${PATH}:" in
  *":${install_dir}:"*) ;;
  *)
    echo "Pablo installed to ${install_dir}/pablo"
    echo "Add this directory to PATH to run 'pablo' anywhere:"
    echo "  export PATH=\"${install_dir}:\$PATH\""
    ;;
esac

echo "Run 'pablo doctor' to verify the agy dependency."
