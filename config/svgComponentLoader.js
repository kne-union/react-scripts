'use strict';

const browserslist = require('browserslist');
const swc = require('@swc/core');
const {
  createSvgComponentModule,
  previousExportFrom,
} = require('./svgComponent');

function jsxRuntime(rootContext) {
  if (process.env.DISABLE_NEW_JSX_TRANSFORM === 'true') {
    return 'classic';
  }

  try {
    require.resolve(
      'react/jsx-runtime',
      rootContext ? { paths: [rootContext] } : undefined
    );
    return 'automatic';
  } catch (e) {
    return 'classic';
  }
}

module.exports = function svgComponentLoader(source) {
  const callback = this.async();
  const previousExport = previousExportFrom(source);
  const filePath = this.resourcePath;

  const compile = svgSource => {
    const jsx = createSvgComponentModule(svgSource, filePath, previousExport);
    const targets = browserslist(undefined, {
      path: this.rootContext,
      env: this.mode === 'production' ? 'production' : 'development',
    });
    const compiled = swc.transformSync(jsx, {
      filename: filePath,
      sourceMaps: Boolean(this.sourceMap),
      jsc: {
        parser: {
          syntax: 'ecmascript',
          jsx: true,
        },
        transform: {
          react: {
            runtime: jsxRuntime(this.rootContext),
            development: this.mode !== 'production',
          },
        },
      },
      env: {
        targets,
      },
      module: {
        type: 'es6',
      },
    });
    const map = compiled.map ? JSON.parse(compiled.map) : undefined;
    callback(null, compiled.code, map);
  };

  const fail = error => callback(error);

  if (!previousExport) {
    try {
      compile(source);
    } catch (error) {
      fail(error);
    }
    return;
  }

  this.fs.readFile(filePath, (error, svgSource) => {
    if (error) {
      fail(error);
      return;
    }
    try {
      compile(svgSource);
    } catch (compileError) {
      fail(compileError);
    }
  });
};
