// Offline verification of the NSIS payload without launching Setup or writing a registry key.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { gunzipSync } = require('node:zlib')
const assert = require('node:assert/strict')
const asar = require('@electron/asar')
const yaml = require('js-yaml')
const config = require('../package.json')
const { releaseIsValid } = require('../app/updates.cjs')
const output = path.resolve('release')
const unpacked = path.join(output, 'win-unpacked')
const artifact = `Orbit-Setup-${config.version}.exe`
const setup = path.join(output, artifact)
const resources = path.join(unpacked, 'resources')
const app = path.join(resources, 'app.asar')
const readYaml = (file) => yaml.load(fs.readFileSync(file, 'utf8'))
const source = readYaml(path.join(resources, 'app-update.yml'))
for (const k of ['provider', 'owner', 'repo']) assert.equal(source[k], config.build.publish[k])
assert.equal(require('../package-lock.json').version, config.version)
const latest = readYaml(path.join(output, 'latest.yml'))
assert.equal(latest.version, config.version)
assert.ok(releaseIsValid(latest, '0.0.0'))
assert.equal(latest.files[0].size, fs.statSync(setup).size)
const bytes = fs.readFileSync(setup)
assert.equal(latest.sha512, crypto.createHash('sha512').update(bytes).digest('base64'))
const map = JSON.parse(gunzipSync(fs.readFileSync(setup + '.blockmap')))
assert.equal(
  map.files.reduce((n, file) => n + file.sizes.reduce((a, b) => a + b, 0), 0),
  bytes.length,
)
for (const file of map.files) assert.equal(file.sizes.length, file.checksums.length)
const extract = (file) => asar.extractFile(app, path.normalize(file))
const pkg = JSON.parse(extract('package.json').toString())
assert.equal(pkg.version, config.version)
assert.equal(pkg.main, config.main)
for (const dep of Object.keys(config.dependencies)) {
  const bundled = JSON.parse(extract('node_modules/' + dep + '/package.json').toString())
  assert.equal(bundled.version, config.dependencies[dep], dep)
}
const list = asar.listPackage(app).map((p) => p.replaceAll('\\', '/').slice(1))
for (const name of fs.readdirSync('app')) {
  const src = 'app/' + name
  assert.ok(fs.readFileSync(src).equals(extract(src)), src + ' packaged bytes differ')
}
for (const file of list) {
  assert.ok(!/^(tests|ui|docs|build|release|profiles)(\/|$)/.test(file), file)
  assert.ok(!/(^|\/)(\.env|connection\.bin|\.npmrc|credentials\.json|\.git)(\.|$|\/)/.test(file), file)
}
for (const file of [
  'OrbitSpeech.exe',
  'app.asar.unpacked/node_modules/@snazzah/davey-win32-x64-msvc/davey.win32-x64-msvc.node',
]) {
  assert.ok(fs.statSync(path.join(resources, file)).size > 1024, file)
}
assert.ok(list.includes('node_modules/opusscript/build/opusscript_native_wasm.wasm'))
assert.ok(fs.readFileSync('LICENSE').equals(fs.readFileSync(path.join(resources, 'LICENSE.txt'))))
const seven = path.resolve('node_modules/electron-winstaller/vendor/7z.exe')
fs.mkdirSync('build', { recursive: true })
const temp = fs.mkdtempSync(path.resolve('build', 'nsis-test-'))
try {
  const unpack = (file, names) =>
    execFileSync(seven, ['e', '-y', '-o' + temp, file, ...names], { windowsHide: true })
  unpack(setup, ['$PLUGINSDIR\\app-64.7z'])
  const archive = path.join(temp, 'app-64.7z')
  const names = [
    'Orbit.exe',
    'resources/app.asar',
    'resources/app-update.yml',
    'resources/OrbitSpeech.exe',
    'resources/LICENSE.txt',
  ]
  unpack(
    archive,
    names.map((s) => s.replaceAll('/', '\\')),
  )
  for (const name of names) {
    const installed = fs.readFileSync(path.join(temp, path.basename(name)))
    assert.ok(installed.equals(fs.readFileSync(path.join(unpacked, name))), name + ' does not match setup')
  }
} finally {
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 })
}
console.log(
  'NSIS payload, app.asar, dependencies, native voice modules, block map, checksum and update feed verified',
  artifact,
)
