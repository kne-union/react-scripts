'use strict';

const assert = require('assert');
const {parseCommands, childEnv} = require('./commands');

const parse = (...values) => parseCommands(['node', 'start.js'].concat(...values.map(value => ['--cmd', value])));
const main = (...values) => (parse(...values).find(command => command.main) || {}).name;

assert.deepStrictEqual(parseCommands(['node', 'start.js']), []);
assert.deepStrictEqual(parse('icon, hidden, before: npm run a:b'), [{
    name: 'icon', command: 'npm run a:b', left: false, right: false, hidden: true, before: true, main: false,
}]);
assert.strictEqual(parseCommands(['--cmd=server: run', '--smoke-test'])[0].command, 'run');

assert.strictEqual(main('a: x', 'b: x'), 'a');
assert.strictEqual(main('a,hidden: x', 'b: x'), 'b');
assert.strictEqual(main('a,right: x', 'b: x'), 'b');
assert.strictEqual(main('a: x', 'b,left: x'), 'b');
assert.strictEqual(main('a,right: x'), undefined);

assert.throws(() => parseCommands(['--cmd']), /Invalid --cmd/);
assert.throws(() => parse('npm start'), /Invalid --cmd/);
assert.throws(() => parse('a: '), /Invalid --cmd/);
assert.throws(() => parse(': x'), /Invalid --cmd/);
assert.throws(() => parse('a,top: x'), /Unknown option "top"/);
assert.throws(() => parse('a,left,hidden: x'), /only one of/);
assert.throws(() => parse('a: x', 'a: y'), /Duplicate/);
assert.throws(() => parse('a,left: x', 'b,left: y'), /Only one --cmd/);

assert.deepStrictEqual(childEnv({PORT: '1', NODE_ENV: 'x', BABEL_ENV: 'x', KEEP: '1'}), {KEEP: '1'});

console.log('commands tests passed');
