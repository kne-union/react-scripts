'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const svgr = require('@svgr/core').default;
const swc = require('@swc/core');
const { createSvgComponentModule } = require('./svgComponent');

const fixtures = [
  '/Users/linzhipeng/Documents/Github/ai-interview-flowup/src/components/Project/ShareReport/download.svg',
  '/Users/linzhipeng/Documents/Github/ai-interview-flowup/src/icon/interview-colorful/recording.svg',
  '/Users/linzhipeng/Documents/Github/ai-interview-flowup/src/components/InterviewReport/hard-skill-icon.svg',
  '/Users/linzhipeng/Documents/Github/ai-interview-flowup/src/icon/interview-colorful/checked.svg',
  '/Users/linzhipeng/Documents/Github/ai-interview-flowup/src/components/Digital/DeviceTesting/CameraTest/avatar-mobile.svg',
  '/Users/linzhipeng/Documents/Github/ai-interview-flowup/src/components/InventoryReport/dot.svg',
  '/Users/linzhipeng/Documents/Github/ai-interview-flowup/src/icon/interview-colorful/user.svg',
  '/Users/linzhipeng/Documents/Github/components-core/src/defaultAvatar.svg',
  '/Users/linzhipeng/Documents/Github/components-core/src/components/Navigation/favicon.svg',
];

function compile(jsx, filename) {
  return swc.transformSync(jsx, {
    filename,
    jsc: {
      parser: { syntax: 'ecmascript', jsx: true },
      transform: { react: { runtime: 'classic' } },
    },
    module: { type: 'commonjs' },
  }).code;
}

function loadModule(code, filename) {
  const module = { exports: {} };
  const wrapper = vm.runInNewContext(
    `(function (require, module, exports) { ${code}\n})`,
    { console }
  );
  wrapper(request => {
    if (request === 'react') {
      return React;
    }
    throw new Error(`Unexpected require: ${request} from ${filename}`);
  }, module, module.exports);
  return module.exports;
}

async function renderWithSvgr(file) {
  const svg = fs.readFileSync(file, 'utf8');
  const jsx = await svgr(
    svg,
    {
      prettier: false,
      svgo: false,
      titleProp: true,
      ref: true,
    },
    {
      caller: {
        name: '@svgr/webpack',
        previousExport: 'export default "URL"',
        defaultPlugins: [
          require('@svgr/plugin-svgo').default,
          require('@svgr/plugin-jsx').default,
        ],
      },
      filePath: file,
    }
  );
  return loadModule(compile(jsx, file), file);
}

function renderWithLocal(file) {
  const svg = fs.readFileSync(file, 'utf8');
  const jsx = createSvgComponentModule(svg, file, 'export default "URL"');
  return loadModule(compile(jsx, file), file);
}

(async () => {
  for (const file of fixtures) {
    if (!fs.existsSync(file)) {
      continue;
    }
    const current = await renderWithSvgr(file);
    const next = renderWithLocal(file);
    assert.equal(next.default, 'URL', file);
    assert.equal(typeof next.ReactComponent, 'object', file);
    const props = { title: 'Icon title', titleId: 'icon-title', width: 12 };
    const currentHtml = renderToStaticMarkup(
      React.createElement(current.ReactComponent, props)
    );
    const nextHtml = renderToStaticMarkup(
      React.createElement(next.ReactComponent, props)
    );
    assert.equal(nextHtml, currentHtml, path.basename(file));
    const untitled = renderToStaticMarkup(
      React.createElement(next.ReactComponent, { titleId: 'icon-title' })
    );
    const currentUntitled = renderToStaticMarkup(
      React.createElement(current.ReactComponent, { titleId: 'icon-title' })
    );
    assert.equal(untitled, currentUntitled, `${path.basename(file)} untitled`);
  }
  console.log('svg component behavior matches current SVGR output');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
