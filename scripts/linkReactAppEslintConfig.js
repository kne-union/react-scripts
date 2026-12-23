'use strict';

const fs = require('fs');
const path = require('path');

const packageRoot = path.resolve(__dirname, '..');
const sourceDir = path.join(packageRoot, 'config/eslint-config-react-app');
const files = ['base.js', 'index.js', 'jest.js', 'package.json'];

function findNodeModulesDirs(startDir) {
  const dirs = [];
  let current = startDir;
  while (true) {
    const parent = path.dirname(current);
    if (path.basename(parent) === 'node_modules') {
      dirs.push(parent);
      break;
    }
    if (parent === current) {
      break;
    }
    current = parent;
  }
  const nested = path.join(startDir, 'node_modules');
  if (fs.existsSync(nested) && fs.statSync(nested).isDirectory()) {
    dirs.push(nested);
  }
  return [...new Set(dirs)];
}

function linkReactAppEslintConfig(nodeModulesDir) {
  const targetDir = path.join(nodeModulesDir, 'eslint-config-react-app');
  fs.mkdirSync(targetDir, { recursive: true });
  files.forEach(file => {
    fs.copyFileSync(path.join(sourceDir, file), path.join(targetDir, file));
  });
  return targetDir;
}

function linkInstalledReactAppEslintConfig() {
  findNodeModulesDirs(packageRoot).forEach(nodeModulesDir => {
    linkReactAppEslintConfig(nodeModulesDir);
  });
}

if (require.main === module) {
  linkInstalledReactAppEslintConfig();
}

module.exports = linkReactAppEslintConfig;
module.exports.linkInstalledReactAppEslintConfig = linkInstalledReactAppEslintConfig;
