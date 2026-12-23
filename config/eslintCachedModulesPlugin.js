'use strict';

const PLUGIN_NAME = 'ESLintCachedModulesPlugin';

// eslint-webpack-plugin only collects files from `succeedModule`. Modules
// restored from the filesystem cache fire `stillValidModule` instead, so a warm
// start lints nothing and reports no warnings. Hand those modules to the ESLint
// plugin once. Later rebuilds reuse the results it keeps in memory.
class ESLintCachedModulesPlugin {
  apply(compiler) {
    const seen = new Set();
    // `thisCompilation` skips child compilers, which keep separate lint results.
    compiler.hooks.thisCompilation.tap(PLUGIN_NAME, compilation => {
      const { succeedModule, stillValidModule } = compilation.hooks;
      succeedModule.tap(PLUGIN_NAME, ({ resource }) => {
        if (resource) {
          seen.add(resource);
        }
      });
      stillValidModule.tap(PLUGIN_NAME, module => {
        if (!module.resource || seen.has(module.resource)) {
          return;
        }
        seen.add(module.resource);
        succeedModule.taps
          .filter(({ name }) => name.startsWith('ESLintWebpackPlugin'))
          .forEach(({ fn }) => fn(module));
      });
    });
  }
}

module.exports = ESLintCachedModulesPlugin;
