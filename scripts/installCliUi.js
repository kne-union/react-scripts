'use strict';

const fs = require('fs');
const path = require('path');
const {spawnSync} = require('child_process');

const cliUiDir = path.join(__dirname, 'cli-ui');
const required = ['ink', 'react', 'chalk', 'wrap-ansi'];

function cliUiReady() {
    return required.every(name => fs.existsSync(path.join(cliUiDir, 'node_modules', name)));
}

function installCliUi() {
    if (cliUiReady()) {
        return;
    }
    const result = spawnSync(
        'npm',
        ['install', '--prefix', cliUiDir, '--omit=dev', '--no-audit', '--no-fund', '--no-package-lock'],
        {stdio: 'inherit'}
    );
    if (result.status !== 0 || !cliUiReady()) {
        console.error('Failed to install the CLI UI dependencies in scripts/cli-ui.');
        process.exit(result.status || 1);
    }
}

if (require.main === module) {
    installCliUi();
}

module.exports = installCliUi;
