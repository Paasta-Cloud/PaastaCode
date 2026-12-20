FROM docker.io/library/rust:1.99.1-bookworm@sha256:e6f2cff35d0f309acf8433b4f05878ed77092602c5065cc81801177da0bb3a9c
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    clang cmake pkg-config nasm binutils zstd jq libfontconfig1-dev libxkbcommon-dev \
    libwayland-dev libx11-dev libxcb1-dev libdbus-1-dev libudev-dev libssl-dev rpm squashfs-tools \
    git ca-certificates file nodejs xvfb xauth fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --uid 10001 --create-home builder \
    && mkdir -p /work/out /work/fixture/plugins/paasta-about/locales \
    && chown -R builder:builder /work
COPY runner.sh /tmp/rune-runner.src
RUN tr -d '\r' </tmp/rune-runner.src >/usr/local/bin/rune-linux && chmod 0755 /usr/local/bin/rune-linux && rm /tmp/rune-runner.src
ENV HOME=/home/builder CARGO_HOME=/work/cargo CARGO_BUILD_JOBS=2 GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0 PATH=/usr/local/cargo/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
USER builder
WORKDIR /work
ENTRYPOINT ["/usr/local/bin/rune-linux"]
