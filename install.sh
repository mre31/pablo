#!/usr/bin/env bash
set -euo pipefail

repo="mre31/pablo"

if [ "$(uname -s)" != "Linux" ] || { [ "$(uname -m)" != "x86_64" ] && [ "$(uname -m)" != "amd64" ]; }; then
  echo "Pablo prebuilt binaries are only available for Linux x86_64 (found $(uname -s) $(uname -m))." >&2
  exit 1
fi

install_dir="${PABLO_INSTALL_DIR:-${HOME}/.local/bin}"
mkdir -p "$install_dir"

asset="pablo-linux-x64"
url="https://github.com/${repo}/releases/latest/download/${asset}"
tmp="$(mktemp)"
sums="$(mktemp)"
trap 'rm -f "$tmp" "$sums"' EXIT

echo "Downloading Pablo..."
curl --fail --location --retry 3 "$url" --output "$tmp"

if curl --fail --silent --location --retry 3 "https://github.com/${repo}/releases/latest/download/SHA256SUMS" --output "$sums"; then
  expected="$(awk -v a="$asset" '$2 == a || $2 == "*" a { print $1 }' "$sums")"
  actual="$(sha256sum "$tmp" | awk '{ print $1 }')"
  if [ -z "$expected" ] || [ "$expected" != "$actual" ]; then
    echo "Checksum verification FAILED for ${asset}; aborting." >&2
    exit 1
  fi
  echo "Checksum verified."
else
  echo "Warning: no SHA256SUMS published for this release; skipping checksum verification." >&2
fi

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
