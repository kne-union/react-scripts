'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const linkReactAppEslintConfig = require('../scripts/linkReactAppEslintConfig');

const bundledBase = path.join(__dirname, 'eslint-config-react-app', 'base.js');
assert.equal(fs.existsSync(bundledBase), true);

const webpackSource = fs.readFileSync(path.join(__dirname, 'webpack.config.js'), 'utf8');
assert.equal(webpackSource.includes("require.resolve('eslint-config-react-app/base')"), false);
assert.equal(webpackSource.includes('eslintConfigReactAppBase'), true);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eslint-config-resolve-'));
const nodeModules = path.join(dir, 'node_modules');
fs.mkdirSync(nodeModules);
linkReactAppEslintConfig(nodeModules);
assert.equal(
  fs.realpathSync(require.resolve('eslint-config-react-app/base', { paths: [dir] })),
  fs.realpathSync(path.join(nodeModules, 'eslint-config-react-app', 'base.js'))
);

fs.rmSync(path.join(nodeModules, 'eslint-config-react-app'), { recursive: true, force: true });
assert.equal(fs.existsSync(path.join(nodeModules, 'eslint-config-react-app')), false);
assert.equal(fs.existsSync(bundledBase), true);

const eslint = require(require.resolve('eslint', { paths: [path.join(__dirname, '..')] }));
const engine = new eslint.ESLint({
  cwd: dir,
  useEslintrc: false,
  resolvePluginsRelativeTo: path.join(__dirname, '..'),
  baseConfig: {
    extends: [bundledBase],
  },
});
engine
  .lintText('const n = 1;\n', { filePath: path.join(dir, 'sample.js') })
  .then(([result]) => {
    assert.equal(result.errorCount, 0);
    console.log('eslintConfigResolve tests passed');
  })
  .catch(error => {
    console.error(error);
    process.exit(1);
  });
