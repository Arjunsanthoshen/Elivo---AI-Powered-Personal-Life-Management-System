/* global __dirname */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const withBuildOpts = require('../plugins/withAndroidBuildOptimizations');

const root = path.resolve(__dirname, '..');

test('withAndroidBuildOptimizations sets caching, parallel, and daemon idempotently', () => {
  const initial = [
    { type: 'property', key: 'android.minSdkVersion', value: '26' },
    { type: 'property', key: 'org.gradle.parallel', value: 'false' },
  ];

  const first = withBuildOpts.ensureGradleBuildOptimizations(initial);
  const second = withBuildOpts.ensureGradleBuildOptimizations(first);

  const byKey = props => Object.fromEntries(props.filter(p => p.type === 'property').map(p => [p.key, p.value]));
  const map = byKey(second);

  assert.equal(map['android.minSdkVersion'], '26');
  assert.equal(map['org.gradle.caching'], 'true');
  assert.equal(map['org.gradle.parallel'], 'true');
  assert.equal(map['org.gradle.daemon'], 'true');
  assert.equal(map['org.gradle.configureondemand'], undefined);
  assert.equal(second.filter(p => p.key === 'org.gradle.caching').length, 1);
  assert.equal(second.filter(p => p.key === 'org.gradle.parallel').length, 1);
  assert.equal(second.filter(p => p.key === 'org.gradle.daemon').length, 1);
});

test('app.json registers both Autofill and Android build optimisation plugins', () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
  const plugins = appJson.expo.plugins.map(entry => (Array.isArray(entry) ? entry[0] : entry));

  assert.ok(plugins.includes('./plugins/withElivoAutofill'));
  assert.ok(plugins.includes('./plugins/withAndroidBuildOptimizations'));
});

test('eas.json enables Gradle and compiler caching and scopes arm64-v8a to development', () => {
  const easJson = JSON.parse(fs.readFileSync(path.join(root, 'eas.json'), 'utf8'));
  const { development, preview, production } = easJson.build;
  const devEmulator = easJson.build['development-emulator'];

  assert.equal(development.developmentClient, true);
  assert.equal(development.android.gradleCommand, ':app:assembleDebug -PreactNativeArchitectures=arm64-v8a');
  assert.equal(development.env.EAS_GRADLE_CACHE, '1');
  assert.equal(development.env.EAS_USE_CACHE, '1');

  assert.equal(devEmulator.extends, 'development');
  assert.equal(devEmulator.android.gradleCommand, ':app:assembleDebug -PreactNativeArchitectures=x86_64');

  assert.equal(preview.env.EAS_GRADLE_CACHE, '1');
  assert.equal(preview.env.EAS_USE_CACHE, '1');

  assert.equal(production.env.EAS_GRADLE_CACHE, '1');
  assert.equal(production.env.EAS_USE_CACHE, '1');
  assert.equal(production.android, undefined);
});

test('.easignore preserves every .gitignore entry and keeps required mobile paths', () => {
  const gitignoreLines = fs
    .readFileSync(path.join(root, '.gitignore'), 'utf8')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l && !l.startsWith('#'));

  const easignoreLines = new Set(
    fs
      .readFileSync(path.join(root, '.easignore'), 'utf8')
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(l => l && !l.startsWith('#')),
  );

  for (const line of gitignoreLines) {
    assert.ok(easignoreLines.has(line), `.easignore is missing .gitignore entry: ${line}`);
  }

  for (const required of ['modules/', 'plugins/', 'src/', 'assets/', 'app.json', 'eas.json']) {
    assert.ok(!easignoreLines.has(required), `.easignore must not exclude required path: ${required}`);
  }
});
