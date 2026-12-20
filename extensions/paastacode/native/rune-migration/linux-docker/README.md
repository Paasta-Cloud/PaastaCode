# Linux x86_64 Rune rehearsal on Windows Docker Desktop

This is an isolated build and offline GUI fixture, not a Linux PaastaCode installer. The default `upstream` binary contains no Paasta code. Optional `paasta-fixture` only stages the four local Paasta About files through the existing allowlisted staging tool; runtime plugin loading, Paasta's full desktop/agent parity, and distribution compatibility are not proven by a successful upstream build or by the no-plugins smoke. No live project, provider, credentials, Docker socket or external display are attached.

Run from the PaastaCode extension root in PowerShell. Use Linux containers on the `desktop-linux` engine. These compile bounds (4 CPU, 12 GiB RAM/no extra swap, 512 processes, 90 minutes) are starting values, not upstream limits; ensure Docker has capacity/free disk before continuing. Finish the Windows resource-intensive build first.

```powershell
docker context show
docker info --format '{{.OSType}}/{{.Architecture}} cpus={{.NCPU}} ram={{.MemTotal}}'
docker system df
$image = 'paasta-rune-linux:2.6.4'
docker build --platform linux/amd64 -t $image native/rune-migration/linux-docker
if ($LASTEXITCODE) { throw 'Linux toolchain image build failed' }
docker run --rm --platform linux/amd64 --network none --cpus 1 --memory 1g --pids-limit 128 --cap-drop ALL --security-opt no-new-privileges $image preflight
if ($LASTEXITCODE) { throw 'Offline Linux prerequisites check failed' }
$runId = [Guid]::NewGuid().ToString('N').Substring(0,12)
$buildName = "rune-linux-build-$runId"
$smokeName = "rune-linux-smoke-$runId"
$artifactDir = (New-Item -ItemType Directory -Path (Join-Path $env:TEMP "rune-linux-artifact-$runId") -ErrorAction Stop).FullName
# Fetch only official pinned source and Cargo dependencies; build and source live in this container.
docker create --name $buildName --platform linux/amd64 --cpus 4 --memory 12g --memory-swap 12g --pids-limit 512 --cap-drop ALL --security-opt no-new-privileges --entrypoint /usr/bin/timeout $image 90m /bin/bash -ec 'rune-linux source && rune-linux metadata && rune-linux build upstream'
if ($LASTEXITCODE) { throw 'Build container creation failed' }
docker start -a $buildName
if ($LASTEXITCODE) { throw 'Compile failed or timed out; inspect the retained build container before retry' }
# Copy only verified artifacts, not the container source/cache or a host workspace.
docker cp "${buildName}:/work/out/." $artifactDir
if ($LASTEXITCODE) { throw 'Artifact export failed' }
docker create --name $smokeName --platform linux/amd64 --network none --cpus 2 --memory 2g --memory-swap 2g --pids-limit 128 --cap-drop ALL --security-opt no-new-privileges $image smoke upstream
if ($LASTEXITCODE) { throw 'Offline smoke container creation failed' }
# Copy the binary and digest only, without host mounts.
docker cp (Join-Path $artifactDir 'upstream-opencode-rune-linux-x86_64') "${smokeName}:/work/out/upstream-opencode-rune-linux-x86_64"
if ($LASTEXITCODE) { throw 'Smoke binary import failed' }
docker cp (Join-Path $artifactDir 'upstream.sha256') "${smokeName}:/work/out/upstream.sha256"
if ($LASTEXITCODE) { throw 'Smoke digest import failed' }
docker start -a $smokeName
if ($LASTEXITCODE) { throw 'Offline render failed; artifact is not GUI verified' }
docker cp "${smokeName}:/work/out/upstream-smoke.png" $artifactDir
if ($LASTEXITCODE) { throw 'Smoke output export failed' }
Get-ChildItem -LiteralPath $artifactDir
# Optional cleanup after reviewing output (only the two containers created above):
docker rm $smokeName $buildName
```

For a fixture-enabled compile, use a fresh build container and change its last command to `rune-linux build paasta-fixture`. Before starting, copy only `prepare-rune-candidate.mjs` to `/work/fixture/` and the four literal files `plugins/paasta-about/{plugin.toml,init.js,locales/en.json,locales/fa.json}` into those same relative paths under `/work/fixture/`, creating the necessary directories as in the image. Never copy or mount the checkout, home, runtime data, account or project. The compile outputs `paasta-fixture-opencode-rune-linux-x86_64`, provenance and checksum. Use that name/prefix for the smoke; the no-server smoke still intentionally disables all plugins. Test the About fixture separately before claiming it loads.

Sources: [OpenCode v2.6.4](https://github.com/anomalyco/opencode/tree/a448ad5c1c124f63b3395a2099a9f19269282247), [Linux CI](https://github.com/anomalyco/opencode/blob/v2.6.4/.github/workflows/_build-desktop.yml), and [Rust official Docker image](https://hub.docker.com/_/rust). This rehearsal uses the Debian system linker, not the release Zig/glibc-2.31 setup; optional browser, office, CEF sidecars, CLI bundle, signed package/install/update flow and AppImage/Deb/RPM parity are out of scope. The pinned release source and Rust image are verified; Debian packages are from the signed image repositories, not a frozen apt snapshot. A toolchain pass or Cargo metadata pass is not a binary or parity proof.
