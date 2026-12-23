'use strict';

const swcLoader = require('swc-loader');

// modules-dev CracoReadmePlugin merges `{ comments: false }` into every
// oneOf rule that already has `options`. babel-loader ignores the extra
// key; SWC rejects unknown fields.
function swcLoaderCompat(source, inputSourceMap, extra) {
  const originalGetOptions =
    typeof this.getOptions === 'function' ? this.getOptions.bind(this) : null;

  if (originalGetOptions) {
    this.getOptions = schema => {
      const options = Object.assign({}, originalGetOptions(schema) || {});
      delete options.comments;
      return options;
    };
  }

  return swcLoader.call(this, source, inputSourceMap, extra);
}

module.exports = swcLoaderCompat;
module.exports.raw = swcLoader.raw;
module.exports.pitch = swcLoader.pitch;
