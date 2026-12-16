#!/usr/bin/env bash
# Downloads the TinyASR models (dkaraush/tinyasr, GPL-3.0-or-later) of the commit that Cargo.toml pins,
# checks the SHA-256 sum of each file and unpacks it. Stops at the first sum that does not match.
# The sums are those of the .gz files as the repository stores them.
# Installs to ~/.local/lib/airepetitor/tinyasr, where the worker looks by default (TINYASR_MODELS overrides).
set -euo pipefail

commit=169abbc3984a909935e89b4b538fa70844863233
dir="${TINYASR_MODELS:-${PDFIUM_DIR:-$HOME/.local/lib/airepetitor}/tinyasr}"

# "sha256  file", the file as stored in the repository
models=(
  "633afa5ce0d5f8395bf340c40d74135e8c688e9039d7a29b2f3793ceb1fe55a9  bg-sr-hr-bs-sl-mk.tzf.gz"
  "7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20  en-es-it-pt.tzf.gz"
  "5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53  en-ru-uk.tzf.gz"
  "bad824503ae2250abab9004e36e863746e540209e01200a2294314e185a6b226  fr-de.tzf.gz"
  "a45ae9ceefd835f445129186d305162ee40a2c7603b2c8bd762e4a51cbb303d7  ja.tzf.gz"
  "90628502ceb88b0d06f7d47a0d01f2a2c5be7ff5df940050c8a58837396a24f0  ko.tzf.gz"
  "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13  silero_vad.onnx.gz"
  "84120b4649fa4d0d44888ef149d03cac9e4cdfd895d3dd17739f07cc63c85f67  tr-az.tzf.gz"
  "5c381dab6ed388ac485c957835e3fe0d67edaebf00c98163b0666dabab478eea  zh.tzf.gz"
)

complete=1
for entry in "${models[@]}"; do
  name="${entry##* }"
  [ -f "$dir/${name%.gz}" ] || complete=0
done
if [ "$complete" = 1 ] && [ "$(cat "$dir/tinyasr.release" 2>/dev/null)" = "$commit" ]; then
  echo "TinyASR models of $commit are already in $dir"
  exit 0
fi

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$dir"
for entry in "${models[@]}"; do
  sha="${entry%% *}"
  name="${entry##* }"
  echo "downloading $name…"
  curl -fsSL --retry 5 --retry-all-errors --retry-delay 3 -o "$tmp/$name" \
    "https://raw.githubusercontent.com/dkaraush/tinyasr/$commit/models/$name"
  if ! echo "$sha  $tmp/$name" | shasum -a 256 -c - >/dev/null; then
    echo "the SHA-256 sum of $name does not match; nothing more is installed" >&2
    exit 1
  fi
  gzip -dc "$tmp/$name" > "$tmp/${name%.gz}"
  install -m 644 "$tmp/${name%.gz}" "$dir/${name%.gz}"
  rm -f "$tmp/$name" "$tmp/${name%.gz}"
done
echo "$commit" > "$dir/tinyasr.release"
echo "installed the TinyASR models in $dir"
