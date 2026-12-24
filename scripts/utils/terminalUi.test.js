'use strict';

const assert = require('assert');
const path = require('path');
const {spawnSync} = require('child_process');

const uiPath = path.join(__dirname, 'terminalUi.js');
const ui = require(uiPath);

const command = (name, main) => ({
    name, main, hidden: false, status: 'running', lines: ['ready'], revision: 1,
});

ui.setCommands([command('server', true), command('mock', false)]);
ui.setDiagnostics({
    errors: [{file: 'a.js', items: [{loc: '1:1', text: 'boom'}], raw: []}],
    hiddenErrors: 0,
    warnings: [{file: 'b.js', items: [{loc: '2:2', text: 'careful'}], raw: []}],
});
assert.deepStrictEqual(ui.listPanels(), ['server', 'Errors', 'Warnings', 'mock']);

const logBridge = require('./logBridge');
const proxyRecords = [];
const stopProxy = logBridge.subscribe(record => {
    if (record.command === 'proxy') {
        proxyRecords.push(record);
    }
});
ui.captureProxy();
console.info('[HPM] Proxy created: /api  -> http://localhost:8040');
console.log('Proxy error: Could not proxy request /api from localhost to http://localhost:8040.');
console.log('See https://nodejs.org/api/errors.html#errors_common_system_errors for more information (ECONNREFUSED).');
console.log('');
console.log('still visible');
assert.deepStrictEqual(ui.listPanels(), ['server', 'Errors', 'Warnings', 'mock', 'Proxy']);
stopProxy();
assert.strictEqual(proxyRecords.length, 3);
assert.strictEqual(proxyRecords[0].message, '[HPM] Proxy created: /api  -> http://localhost:8040');
assert.strictEqual(proxyRecords[1].level, 'error');
assert.match(proxyRecords[2].message, /^See https:\/\/nodejs\.org\/api\/errors\.html/);

const printed = spawnSync(process.execPath, ['-e', `
    const ui = require(${JSON.stringify(uiPath)});
    ui.captureProxy();
    console.info('[HPM] Proxy created: / -> http://localhost:8040');
    console.log('keep me');
    console.log('Proxy error: Could not proxy request / from localhost to http://localhost:8040.');
    console.log('See https://nodejs.org/api/errors.html#errors_common_system_errors for more information (ECONNREFUSED).');
    console.log('');
    console.log('after');
`], {encoding: 'utf8'});

assert.strictEqual(printed.status, 0, printed.stderr);
assert.match(printed.stdout, /\[proxy\] \[HPM\] Proxy created: \/ -> http:\/\/localhost:8040/);
assert.match(printed.stdout, /\[proxy\] Proxy error:/);
assert.match(printed.stdout, /\[proxy\] See https:\/\/nodejs\.org\/api\/errors\.html/);
assert.match(printed.stdout, /^keep me$/m);
assert.match(printed.stdout, /^after$/m);
assert.doesNotMatch(printed.stdout, /^\[HPM\]/m);
assert.doesNotMatch(printed.stdout, /^Proxy error:/m);

const banner = spawnSync(process.execPath, ['-e', `
    const ui = require(${JSON.stringify(uiPath)});
    ui.setProject({name: 'demo', version: '1.0.0'});
    ui.printResult('success', 'Compiled');
`], {encoding: 'utf8'});
assert.strictEqual(banner.status, 0, banner.stderr);
assert.match(banner.stdout, /Powered by kne-union {2}https:\/\/github\.com\/kne-union/);
assert.match(banner.stdout, new RegExp(`Directory\\s+${process.cwd().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));

console.log('terminalUi tests passed');
