#!/bin/bash
set -euo pipefail
umask 077
export LC_ALL=C.UTF-8
readonly revision=a448ad5c1c124f63b3395a2099a9f19269282247
readonly rune=0762f0724dee1661040455f44d7d7178e71410d8
readonly psychoscript=8e22e3f360341c831c7483b6fa3589da310fd180
readonly src=/work/source desktop=/work/source/packages/desktop out=/work/out

preflight() {
  test "$(uname -m)" = x86_64
  test "$(id -u)" = 10001
  test "$(rustc --version | cut -d' ' -f2)" = 1.99.1
  for x in cargo git cmake clang nasm readelf file Xvfb xvfb-run xauth node; do command -v "$x" >/dev/null; done
  pkg-config --exists fontconfig xkbcommon wayland-client x11 xcb dbus-1 libudev openssl
  printf 'Rune Linux prereqs OK (amd64, Rust 1.99.1)\n'
}
source_check() {
  test "$(git -C "$src" rev-parse HEAD)" = "$revision"
  git -C "$src" diff --quiet HEAD --
  grep -Fq "git+https://github.com/anomalyco/rune?rev=$rune#$rune" "$desktop/Cargo.lock"
  grep -Fq "git+https://github.com/anomalyco/psychoscript?rev=$psychoscript#$psychoscript" "$desktop/Cargo.lock"
  grep -Eq '^channel[[:space:]]*=[[:space:]]*"1\.99\.1"[[:space:]]*$' "$desktop/rust-toolchain.toml"
  sha256sum "$desktop/Cargo.lock"
}

case "${1:-}" in
  preflight) preflight ;;
  source)
    preflight
    mkdir "$src"
    git -C "$src" init --template= -q
    git -C "$src" -c core.hooksPath=/dev/null fetch --depth 1 --no-tags https://github.com/anomalyco/opencode.git refs/tags/v2.6.4
    test "$(git -C "$src" rev-parse FETCH_HEAD)" = "$revision"
    git -C "$src" -c core.hooksPath=/dev/null checkout --detach --quiet "$revision"
    source_check
    ;;
  metadata|build)
    preflight
    source_check
    cd "$desktop"
    if [[ "$1" == metadata ]]; then
      cargo metadata --format-version 1 --locked --no-deps > /dev/null
      printf 'Pinned manifest metadata verified (no dependency fetch)\n'
      exit
    fi
    kind="${2:-upstream}"
    case "$kind" in
      upstream)
        test -z "$(git -C "$src" ls-files --others --exclude-standard packages/desktop/plugins)"
        ;;
      paasta-fixture)
        test -f /work/fixture/prepare-rune-candidate.mjs
        node /work/fixture/prepare-rune-candidate.mjs "$src"
        ;;
      *) exit 2 ;;
    esac
    export OPENCODE_RUNE_BUNDLE_CLI=0 CARGO_TARGET_DIR=/work/target
    cargo build --locked -p opencode-desktop --profile release-quick
    source_check
    mkdir -p "$out"
    install -m 0755 /work/target/release-quick/opencode-desktop "$out/$kind-opencode-rune-linux-x86_64"
    file "$out/$kind-opencode-rune-linux-x86_64"
    readelf -h "$out/$kind-opencode-rune-linux-x86_64" | grep -Eq 'Machine:.*X86-64'
    (cd "$out"; sha256sum "$kind-opencode-rune-linux-x86_64" > "$kind.sha256")
    printf '%s\n' "$revision" > "$out/$kind.commit"
    ;;
  smoke)
    case "${2:-}" in upstream|paasta-fixture) kind="$2";; *) exit 2;; esac
    mkdir -p "$out"
    # This stage must run in a fresh --network none container. Refuse non-loopback interfaces.
    test "$(ls /sys/class/net)" = lo
    (cd "$out"; sha256sum --strict -c "$kind.sha256")
    mkdir /work/smoke
    cd /work/smoke
    install -m 0755 "$out/$kind-opencode-rune-linux-x86_64" "$PWD/rune-linux-smoke"
    env -i PATH=/usr/bin:/bin LANG=C.UTF-8 \
      HOME="$PWD" XDG_CONFIG_HOME="$PWD/config" XDG_DATA_HOME="$PWD/data" \
      XDG_STATE_HOME="$PWD/state" XDG_CACHE_HOME="$PWD/cache" RUNE_DIRS_ROOT="$PWD" \
      OPENCODE_NO_LOCAL_SERVER=1 OPENCODE_RUNE_OTEL=0 OPENCODE_RUNE_HOLD_UPDATER_DORMANT=1 \
      timeout 60s xvfb-run -a -s '-screen 0 1280x800x24' "$PWD/rune-linux-smoke" --server http://127.0.0.1:9 \
      --no-local-server --no-plugins --scene no-server --snap "$out/$kind-smoke.png"
    file "$out/$kind-smoke.png" | grep -Eq 'PNG image data, [1-9][0-9]{2,3} x [1-9][0-9]{2,3}'
    ;;
  *) printf 'Usage: preflight | source | metadata | build [upstream|paasta-fixture] | smoke <kind>\n' >&2; exit 2 ;;
esac
