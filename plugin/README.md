# KYROlll SOUL — plug-in sources

This is the real KYROlll SOUL plug-in: a JUCE 8 Audio Unit + VST3 with a
JUCE-free DSP core, so the sound can be tested without a host.

```
src/core/     SoulEngine, tape saturator, glue compressor, tone stack, wow/flutter
src/plugin/   AudioProcessor (parameters, state) and the faceplate editor
src/ui/       rusted faceplate texture, flower emblem, knob and switch
tests/        dependency-free DSP suite (30 checks)
```

The sources mirror the `kyroiii-plugin` project in `KYROlll - PLUGIN`; this
copy is what KyROlll MANAGER builds and ships. To refresh it after working in
the plug-in project:

```bash
rsync -a --delete \
  "$HOME/KYROlll - PLUGIN/kyroiii-plugin/{src,tests,assets}" \
  plugin/
```

`CMakeLists.txt`, `CMakePresets.json` and `VERSION` are maintained here: the
version comes from `catalog.json` (passed as `-DKYRO_SOUL_VERSION`), the AU
component codes are pinned to `KYRO` / `Ksou` for compatibility with every
published build, and the build targets only the formats the manager installs
(AU + VST3).

Build it through the manager so the version and packaging stay in step:

```bash
npm run plugin:package                      # version from catalog.json
node scripts/build-juce-plugin.js --test    # AU + VST3 and the DSP suite
```

Both commands fetch JUCE 8.0.15 into `build/plugin/JUCE` on first use (or set
`KYRO_SOUL_JUCE_PATH`) and install CMake/Ninja into `build/plugin/tools` when
they are not on the PATH.

The Windows VST3 is compiled from these same sources with MSVC on Windows:
`.github/workflows/build-windows-vst3.yml` builds it on `windows-latest`, and
`npm run plugin:package` packages it on a Windows host. A macOS host cannot
produce a Windows binary, so the repository never ships a placeholder one.
