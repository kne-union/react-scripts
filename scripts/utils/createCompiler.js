'use strict';

const forkTsCheckerWebpackPlugin = require('react-dev-utils/ForkTsCheckerWebpackPlugin');
const chalk = require('react-dev-utils/chalk');
const {collectDiagnostics} = require('./diagnostics');
const ui = require('./terminalUi');
const logBridge = require('./logBridge');

function formatDiagnostic(group) {
    const lines = [];
    if (group.file) {
        lines.push(group.file);
    }
    (group.items || []).forEach(item => {
        const rule = item.rule ? `  ${item.rule}` : '';
        lines.push(`${item.loc ? `${item.loc}  ` : ''}${item.text || ''}${rule}`.trim());
    });
    (group.raw || []).forEach(line => lines.push(line));
    return lines.join('\n');
}

function emitDiagnostics(level, groups) {
    const time = new Date().toISOString();
    (groups || []).forEach(group => {
        const message = formatDiagnostic(group);
        if (message) {
            logBridge.emit({time, source: 'compiler', level, message});
        }
    });
}

function createCompiler({
    appName, appVersion, config, urls, useYarn, useTypeScript, webpack,
}) {
    let compiler;
    try {
        compiler = webpack(config);
    } catch (err) {
        console.log(chalk.red('Failed to compile.'));
        console.log();
        console.log(err.message || err);
        console.log();
        process.exit(1);
    }

    ui.setProject({name: appName, version: appVersion, tag: 'development', urls});
    new webpack.ProgressPlugin({activeModules: false, entries: true, handler: ui.progress}).apply(compiler);

    compiler.hooks.invalid.tap('invalid', () => {
        ui.begin('Compiling', {clear: true});
    });

    let tsMessagesPromise;

    if (useTypeScript) {
        forkTsCheckerWebpackPlugin
            .getCompilerHooks(compiler)
            .waiting.tap('awaitingTypeScriptCheck', () => {
                ui.progress(0.99, 'waiting for typecheck');
            });
    }

    const report = stats => {
        const {errors, hiddenErrors, warnings, warningCount} = collectDiagnostics(stats.toJson({
            all: false, warnings: true, errors: true,
        }));

        ui.setDiagnostics({errors, hiddenErrors, warnings});
        ui.end();
        emitDiagnostics('error', errors);
        emitDiagnostics('warn', warnings);
        if (hiddenErrors) {
            logBridge.emit({
                time: new Date().toISOString(),
                source: 'compiler',
                level: 'error',
                message: `${hiddenErrors} more error${hiddenErrors > 1 ? 's' : ''} hidden. Fix this one first.`,
            });
        }

        // A clean compile emits no diagnostics. The web terminal and MCP treat
        // an empty compiler log as still compiling, so record the result itself.
        const resultMessage = errors.length
            ? 'Failed to compile'
            : warnings.length
                ? `Compiled with ${warningCount} warning${warningCount > 1 ? 's' : ''}`
                : 'Compiled successfully';
        logBridge.emit({
            time: new Date().toISOString(),
            source: 'compiler',
            level: errors.length ? 'error' : warnings.length ? 'warn' : 'log',
            message: resultMessage
        });

        if (errors.length) {
            ui.printResult('error', 'Failed to compile');
            ui.printDiagnostics('error', errors, {hidden: hiddenErrors});
            ui.printDiagnostics('warning', warnings, {preview: ui.WARNING_PREVIEW});
        } else if (warnings.length) {
            ui.printResult('warning', `Compiled with ${warningCount} warning${warningCount > 1 ? 's' : ''}`, `Not optimized. For production run ${useYarn ? 'yarn' : 'npm run'} build`);
            ui.printDiagnostics('warning', warnings, {preview: ui.WARNING_PREVIEW});
        } else {
            ui.printResult('success', 'Compiled successfully', `Not optimized. For production run ${useYarn ? 'yarn' : 'npm run'} build`);
        }
    };

    compiler.hooks.done.tap('done', stats => {
        if (stats.hasErrors()) {
            report(stats);
            return;
        }
        // Not returned to webpack: the dev server should not wait for the bar.
        ui.complete().then(current => current && report(stats));
    });

    const isSmokeTest = process.argv.some(arg => arg.indexOf('--smoke-test') > -1);
    if (isSmokeTest) {
        compiler.hooks.failed.tap('smokeTest', async () => {
            await tsMessagesPromise;
            process.exit(1);
        });
        compiler.hooks.done.tap('smokeTest', async stats => {
            await tsMessagesPromise;
            if (stats.hasErrors() || stats.hasWarnings()) {
                process.exit(1);
            } else {
                process.exit(0);
            }
        });
    }

    return compiler;
}

module.exports = createCompiler;
