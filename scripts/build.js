// @remove-on-eject-begin
/**
 * Copyright (c) 2015-present, Facebook, Inc.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */
// @remove-on-eject-end
'use strict';

// Do this as the first thing so that any code reading it knows the right env.
process.env.BABEL_ENV = 'production';
process.env.NODE_ENV = 'production';

// Makes the script crash on unhandled rejections instead of silently
// ignoring them. In the future, promise rejections that are not handled will
// terminate the Node.js process with a non-zero exit code.
process.on('unhandledRejection', err => {
    throw err;
});

// Ensure environment variables are read.
require('../config/env');

const path = require('path');
const fs = require('fs-extra');
const bfj = require('bfj');
const webpack = require('webpack');
const configFactory = require('../config/webpack.config');
const paths = require('../config/paths');
const checkRequiredFiles = require('./utils/checkRequiredFiles');
const {measureFileSizesBeforeBuild} = require('react-dev-utils/FileSizeReporter');
const {collectDiagnostics, count} = require('./utils/diagnostics');
const printBuildReport = require('./utils/buildReport');
const ui = require('./utils/terminalUi');

// These sizes are pretty large. We'll warn for bundles exceeding them.
const WARN_AFTER_BUNDLE_GZIP_SIZE = 512 * 1024;
const WARN_AFTER_CHUNK_GZIP_SIZE = 1024 * 1024;

const isInteractive = process.stdout.isTTY;

// Warn and crash if required files are missing
if (!checkRequiredFiles([paths.appHtml, paths.appIndexJs])) {
    process.exit(1);
}

const argv = process.argv.slice(2);
const writeStatsJson = argv.indexOf('--stats') !== -1;

// Generate configuration
const config = configFactory('production');

// We require that you explicitly set browsers and do not fall back to
// browserslist defaults.
const {checkBrowsers} = require('react-dev-utils/browsersHelper');
checkBrowsers(paths.appPath, isInteractive)
    .then(() => {
        // First, read the current file sizes in build directory.
        // This lets us display how much they changed later.
        return measureFileSizesBeforeBuild(paths.appBuild);
    })
    .then(previousFileSizes => {
        // Remove all content but keep the directory so that
        // if you're in it, you don't end up in Trash
        fs.emptyDirSync(paths.appBuild);
        // Merge with the public folder
        copyPublicFolder();
        // Start the webpack build
        return build(previousFileSizes);
    })
    .then(({stats, previousFileSizes, warnings}) => {
        const warningCount = count(warnings);
        ui.end();
        if (warningCount) {
            ui.printResult('warning', `Built with ${warningCount} warning${warningCount > 1 ? 's' : ''}`);
            ui.printDiagnostics('warning', warnings, {preview: ui.WARNING_PREVIEW});
        } else {
            ui.printResult('success', 'Built successfully');
        }
        printBuildReport({
            stats,
            previousFileSizes,
            limits: {main: WARN_AFTER_BUNDLE_GZIP_SIZE, chunk: WARN_AFTER_CHUNK_GZIP_SIZE},
            buildFolder: path.relative(process.cwd(), paths.appBuild),
            publicPath: config.output.publicPath,
        });
    }, err => {
        const tscCompileOnError = process.env.TSC_COMPILE_ON_ERROR === 'true';
        ui.end();
        if (tscCompileOnError) {
            ui.printResult('warning', 'Built with type errors, check them before deploying');
        } else {
            ui.printResult('error', (err && err.title) || 'Failed to build');
        }
        if (err && err.diagnostics) {
            ui.printDiagnostics(tscCompileOnError ? 'warning' : 'error', err.diagnostics, {hidden: err.hiddenErrors});
        } else {
            console.error(err);
        }
        if (!tscCompileOnError) {
            process.exit(1);
        }
    })
    .catch(err => {
        if (err && err.message) {
            console.log(err.message);
        }
        console.error(err);
        process.exit(1);
    });

// Create the production build and print the deployment instructions.
function build(previousFileSizes) {
    const {name, version} = require(paths.appPackageJson);
    ui.setProject({name, version, tag: 'production'});
    ui.begin('Building');

    const compiler = webpack(config);
    new webpack.ProgressPlugin({activeModules: false, entries: true, handler: ui.progress}).apply(compiler);
    return new Promise((resolve, reject) => {
        compiler.run(async (err, stats) => {
            if (!err && !stats.hasErrors()) {
                await ui.complete();
            }
            let json;
            if (err) {
                if (!err.message) {
                    return reject(err);
                }

                let message = err.message;

                // Add additional information for postcss errors
                if (Object.prototype.hasOwnProperty.call(err, 'postcssNode')) {
                    message += '\nCompileError: Begins at CSS selector ' + err['postcssNode'].selector;
                }

                // `bail` hands over the raw error, so locate it here as stats would.
                const moduleName = err.module && err.module.readableIdentifier(compiler.requestShortener);
                const loc = err.loc && err.loc.start ? `${err.loc.start.line}:${err.loc.start.column}` : '';
                json = {errors: [{message, moduleName, loc}], warnings: []};
            } else {
                json = stats.toJson({all: false, warnings: true, errors: true});
            }
            const {errors, hiddenErrors, warnings} = collectDiagnostics(json);
            if (errors.length) {
                return reject(Object.assign(new Error('Failed to build'), {diagnostics: errors, hiddenErrors}));
            }
            if (process.env.CI && (typeof process.env.CI !== 'string' || process.env.CI.toLowerCase() !== 'false') && json.warnings.length) {
                // Ignore sourcemap warnings in CI builds. See #8227 for more info.
                const filtered = json.warnings.filter(w => !/Failed to parse source map/.test(w.message));
                if (filtered.length) {
                    return reject(Object.assign(new Error('Failed to build'), {
                        title: 'Failed to build: warnings are treated as errors because process.env.CI = true',
                        diagnostics: collectDiagnostics({warnings: filtered}).warnings,
                    }));
                }
            }

            const resolveArgs = {
                stats, previousFileSizes, warnings,
            };

            if (writeStatsJson) {
                return bfj
                    .write(paths.appBuild + '/bundle-stats.json', stats.toJson())
                    .then(() => resolve(resolveArgs))
                    .catch(error => reject(new Error(error)));
            }

            return resolve(resolveArgs);
        });
    });
}

function copyPublicFolder() {
    fs.copySync(paths.appPublic, paths.appBuild, {
        dereference: true, filter: file => file !== paths.appHtml,
    });
}
