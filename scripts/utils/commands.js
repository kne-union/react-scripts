'use strict';

const {spawn} = require('child_process');
const ui = require('./terminalUi');
const logBridge = require('./logBridge');

const LOG_LIMIT = 5000;
const OPTIONS = ['left', 'right', 'hidden', 'before'];

function parseCommand(value) {
    const colon = value.indexOf(':');
    const [name, ...options] = value.slice(0, Math.max(0, colon)).split(',').map(part => part.trim());
    const command = value.slice(colon + 1).trim();
    if (!name || !command) {
        throw new Error(`Invalid --cmd "${value}". Use --cmd "name[,options]: command".`);
    }
    const unknown = options.find(option => !OPTIONS.includes(option));
    if (unknown !== undefined) {
        throw new Error(`Unknown option "${unknown}" in --cmd "${name}". Use ${OPTIONS.join(', ')}.`);
    }
    if (options.filter(option => option !== 'before').length > 1) {
        throw new Error(`Use only one of left, right, hidden in --cmd "${name}".`);
    }
    const flags = {};
    OPTIONS.forEach(option => {
        flags[option] = options.includes(option);
    });
    return Object.assign({name, command}, flags);
}

// Reads every `--cmd "name[,options]: command"`. `main` marks the command that
// comes before errors and warnings: the `left` one, else the first shown one.
function parseCommands(argv = process.argv) {
    const commands = [];
    argv.forEach((arg, index) => {
        if (arg === '--cmd') {
            commands.push(parseCommand(argv[index + 1] || ''));
        } else if (arg.startsWith('--cmd=')) {
            commands.push(parseCommand(arg.slice('--cmd='.length)));
        }
    });
    commands.forEach(({name}, index) => {
        if (commands.findIndex(other => other.name === name) !== index) {
            throw new Error(`Duplicate --cmd name "${name}".`);
        }
    });
    if (commands.filter(({left}) => left).length > 1) {
        throw new Error('Only one --cmd can use "left".');
    }
    const main = commands.find(({left}) => left) || commands.find(({right, hidden}) => !right && !hidden);
    return commands.map(command => Object.assign(command, {main: command === main}));
}

function childEnv(source = process.env) {
    const env = Object.assign({}, source);
    // Frontend start sets these for webpack. Sub commands must keep their own.
    delete env.PORT;
    delete env.NODE_ENV;
    delete env.BABEL_ENV;
    return env;
}

let children = [];

function run(command, cwd) {
    const pending = {stdout: '', stderr: ''};
    Object.assign(command, {status: 'running', lines: [], revision: 0});

    const pushLine = (line, stream) => {
        // Keep colors, drop cursor moves and clears that would break the screen.
        const text = line.replace(/\t/g, '  ').replace(/\r/g, '').replace(/\u001B(?:\[[0-9;?]*[A-Za-ln-z]|c)/g, '');
        if (!text) {
            return;
        }
        command.lines.push(text);
        if (command.lines.length > LOG_LIMIT) {
            command.lines.shift();
        }
        ui.commandChanged(command, text);
        logBridge.emit({
            time: new Date().toISOString(),
            source: 'backend',
            level: stream === 'stderr' ? 'error' : 'log',
            message: text,
            command: command.name,
        });
    };

    return new Promise(resolve => {
        const child = spawn(command.command, {
            cwd,
            env: childEnv(),
            shell: true,
            detached: process.platform !== 'win32',
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        children.push(child);

        ['stdout', 'stderr'].forEach(stream => {
            child[stream].setEncoding('utf8');
            child[stream].on('data', chunk => {
                const parts = (pending[stream] + chunk).split('\n');
                pending[stream] = parts.pop();
                parts.forEach(line => pushLine(line, stream));
            });
        });

        const finish = (status, code) => {
            children = children.filter(item => item !== child);
            pushLine(pending.stdout, 'stdout');
            pushLine(pending.stderr, 'stderr');
            Object.assign(command, {status, failed: status === 'failed' || code > 0});
            ui.commandChanged(command);
            resolve(code);
        };
        child.on('error', err => {
            pushLine(err.message, 'stderr');
            finish('failed', 1);
        });
        // `close` fires after the output streams end, so no last line is lost.
        child.on('close', (code, signal) => {
            if (signal) {
                finish(`stopped ${signal}`, 1);
            } else {
                finish(code ? `exited ${code}` : 'done', code);
            }
        });
    });
}

// Starts all commands. Resolves with the first `before` command that failed, or
// undefined once all of them succeeded.
function start(commands, cwd) {
    if (process.argv.some(arg => arg.indexOf('--smoke-test') > -1)) {
        return Promise.resolve();
    }
    const runs = commands.map(command => ({command, exit: run(command, cwd)}));
    ui.setCommands(commands);
    return new Promise(resolve => {
        const required = runs.filter(({command}) => command.before);
        required.forEach(({command, exit}) => exit.then(code => code && resolve(command)));
        Promise.all(required.map(({exit}) => exit)).then(() => resolve());
    });
}

function stop() {
    children.forEach(child => {
        try {
            if (process.platform !== 'win32') {
                process.kill(-child.pid, 'SIGTERM');
            } else {
                child.kill('SIGTERM');
            }
        } catch (err) {
            // The child process already exited.
        }
    });
}

module.exports = {parseCommands, childEnv, start, stop};
