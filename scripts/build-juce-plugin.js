'use strict';

/**
 * Builds the real KYROlll SOUL plug-in (AU + VST3) from `plugin/`.
 *
 * The sources under plugin/ are the actual JUCE 8 plug-in: the JUCE-free DSP
 * engine in plugin/src/core, the AudioProcessor and faceplate in
 * plugin/src/plugin and plugin/src/ui, and the official flower emblem. This
 * script only drives the build, so the bytes that ship are compiled from that
 * source tree and nothing else.
 *
 * Requirements: macOS with the Command Line Tools, CMake 3.22+ and Ninja. When
 * either tool is missing the script installs a private copy under
 * build/plugin/tools, and it clones the pinned JUCE release into
 * build/plugin/JUCE unless KYRO_SOUL_JUCE_PATH points at a checkout.
 *
 * Usage:
 *   node scripts/build-juce-plugin.js            # AU + VST3 for catalog.json's version
 *   node scripts/build-juce-plugin.js --test     # also run the DSP suite
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const PLUGIN_DIR = path.join(ROOT, 'plugin');
const BUILD_ROOT = path.join(ROOT, 'build', 'plugin');
const CMAKE_BUILD_DIR = path.join(BUILD_ROOT, 'cmake');
const TOOLS_DIR = path.join(BUILD_ROOT, 'tools');
const JUCE_TAG = '8.0.15';
const ARCHITECTURES = process.env.KYROLLL_PLUGIN_ARCHS || 'arm64;x86_64';

const AU_NAME = 'KYROlll: KYROlll SOUL';
const AU_DESCRIPTION = 'KYROlll SOUL';

function run(command, args, options = {}) {
  execFileSync(command, args, { stdio: 'inherit', ...options });
}

function capture(command, args) {
  return execFileSync(command, args, { encoding: 'utf8' }).trim();
}

function hasCommand(command) {
  try {
    execFileSync(command, ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolve CMake/Ninja without requiring a Homebrew install: an explicit env
 * var wins, then the PATH, then a private venv under build/plugin/tools.
 */
function resolveTool(name, envVar) {
  const explicit = process.env[envVar];
  if (explicit) {
    if (!fs.existsSync(explicit)) throw new Error(`${envVar} points at a missing file: ${explicit}`);
    return explicit;
  }

  const local = path.join(TOOLS_DIR, 'bin', name);
  if (fs.existsSync(local)) return local;

  if (hasCommand(name)) return name;

  console.log(`${name} is not installed; creating a private toolchain in build/plugin/tools…`);
  const python = process.env.PYTHON || 'python3';
  if (!fs.existsSync(TOOLS_DIR)) run(python, ['-m', 'venv', TOOLS_DIR]);
  run(path.join(TOOLS_DIR, 'bin', 'pip'), ['install', '--quiet', '--disable-pip-version-check', 'cmake', 'ninja']);
  if (!fs.existsSync(local)) throw new Error(`Could not install ${name} into ${path.relative(ROOT, TOOLS_DIR)}`);
  return local;
}

function resolveJuce() {
  const explicit = process.env.KYRO_SOUL_JUCE_PATH;
  if (explicit) {
    if (!fs.existsSync(path.join(explicit, 'modules', 'juce_core')))
      throw new Error(`KYRO_SOUL_JUCE_PATH is not a JUCE checkout: ${explicit}`);
    return explicit;
  }

  const local = path.join(BUILD_ROOT, 'JUCE');
  if (fs.existsSync(path.join(local, 'modules', 'juce_core'))) return local;

  console.log(`Fetching JUCE ${JUCE_TAG} into build/plugin/JUCE…`);
  run('git', ['clone', '--quiet', '--depth', '1', '--branch', JUCE_TAG, 'https://github.com/juce-framework/JUCE.git', local]);
  return local;
}

function catalogVersion() {
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'catalog.json'), 'utf8'));
  const plugin = catalog.plugins.find((entry) => entry.id === 'kyrolll-soul');
  if (!plugin) throw new Error('catalog.json has no kyrolll-soul entry');
  return plugin.version;
}

/** JUCE already writes "Manufacturer: Product" plus the description; force it
 *  so hosts always show a KYROlll folder containing KYROlll SOUL. */
function stampAuNaming(auBundle) {
  const plist = path.join(auBundle, 'Contents', 'Info.plist');
  run('plutil', ['-replace', 'AudioComponents.0.name', '-string', AU_NAME, plist]);
  run('plutil', ['-replace', 'AudioComponents.0.description', '-string', AU_DESCRIPTION, plist]);
}

/**
 * Configure + build the plug-in. Returns the artefact paths.
 */
function buildPlugin({ version = catalogVersion(), formats = 'AU VST3', archs = ARCHITECTURES } = {}) {
  if (process.platform !== 'darwin') {
    throw new Error('The AU/VST3 plug-in build needs macOS; build the Windows VST3 on a Windows host.');
  }

  const cmake = resolveTool('cmake', 'CMAKE');
  const ninja = resolveTool('ninja', 'NINJA');
  const juce = resolveJuce();

  // JUCE's helper targets re-run CMake in child projects; they find the build
  // program through PATH, so the private toolchain has to be visible there.
  const toolDirs = [...new Set([path.dirname(cmake), path.dirname(ninja)])];
  process.env.PATH = [...toolDirs, process.env.PATH].join(path.delimiter);

  // CMake, the juceaide helper and the VST3 manifest helper all cache absolute
  // paths, so a build tree is only reusable for the exact configuration that
  // created it (different JUCE checkout, toolchain or architectures → rebuild).
  const stampFile = path.join(BUILD_ROOT, 'build-config.json');
  const configuration = JSON.stringify({
    juce: path.resolve(juce),
    cmake: path.resolve(cmake),
    ninja: path.resolve(ninja),
    archs,
    formats,
  });
  const previous = fs.existsSync(stampFile) ? fs.readFileSync(stampFile, 'utf8').trim() : null;
  if (previous !== configuration) fs.rmSync(CMAKE_BUILD_DIR, { recursive: true, force: true });

  fs.mkdirSync(CMAKE_BUILD_DIR, { recursive: true });

  const configureArgs = [
    '-S',
    PLUGIN_DIR,
    '-B',
    CMAKE_BUILD_DIR,
    '-G',
    'Ninja',
    '-DCMAKE_MAKE_PROGRAM=' + ninja,
    '-DCMAKE_BUILD_TYPE=Release',
    '-DCMAKE_OSX_ARCHITECTURES=' + archs,
    '-DCMAKE_OSX_DEPLOYMENT_TARGET=12.0',
    '-DKYRO_SOUL_VERSION=' + version,
    '-DKYRO_SOUL_JUCE_PATH=' + juce,
    '-DKYRO_SOUL_FORMATS=' + formats,
    '-DKYRO_SOUL_BUILD_TESTS=ON',
  ];
  console.log(`Configuring KYROlll SOUL ${version} (${archs})…`);
  run(cmake, configureArgs);
  fs.writeFileSync(stampFile, `${configuration}\n`, 'utf8');

  const wanted = [];
  if (formats.includes('AU')) wanted.push('KyroSoul_AU');
  if (formats.includes('VST3')) wanted.push('KyroSoul_VST3');

  console.log('Building…');
  run(cmake, ['--build', CMAKE_BUILD_DIR, '--target', ...wanted, '--parallel']);

  const releaseDir = path.join(CMAKE_BUILD_DIR, 'KyroSoul_artefacts', 'Release');
  const au = path.join(releaseDir, 'AU', 'KYROlll SOUL.component');
  const vst3 = path.join(releaseDir, 'VST3', 'KYROlll SOUL.vst3');

  if (formats.includes('AU')) {
    if (!fs.existsSync(au)) throw new Error(`AU build produced no bundle at ${au}`);
    stampAuNaming(au);
  }

  if (formats.includes('VST3') && !fs.existsSync(vst3)) throw new Error(`VST3 build produced no bundle at ${vst3}`);

  return {
    version,
    au: formats.includes('AU') ? au : null,
    vst3: formats.includes('VST3') ? vst3 : null,
  };
}

/** Compile and run the dependency-free DSP suite straight from plugin/tests. */
function runDspTests() {
  const cxx = process.env.CXX || 'clang++';
  const binary = path.join(BUILD_ROOT, 'soul-engine-tests');
  fs.mkdirSync(BUILD_ROOT, { recursive: true });
  run(cxx, [
    '-std=c++17',
    '-O2',
    '-I',
    path.join(PLUGIN_DIR, 'src'),
    '-o',
    binary,
    path.join(PLUGIN_DIR, 'tests', 'soul_engine_test.cpp'),
    path.join(PLUGIN_DIR, 'src', 'core', 'SoulEngine.cpp'),
  ]);
  const output = capture(binary, []);
  console.log(output.split('\n').slice(-3).join('\n'));
  return output;
}

function main() {
  const test = process.argv.includes('--test');
  const built = buildPlugin();
  console.log(`\nAU   ${path.relative(ROOT, built.au)}`);
  console.log(`VST3 ${path.relative(ROOT, built.vst3)}`);
  if (test) runDspTests();
}

module.exports = { buildPlugin, runDspTests, AU_NAME, AU_DESCRIPTION, catalogVersion };

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error('PLUGIN BUILD FAIL:', err.message);
    process.exitCode = 1;
  }
}
