'use strict';

const path = require('path');
const camelcase = require('camelcase');
const { parse } = require('svg-parser');
const {
  ATTRIBUTE_MAPPING,
  ELEMENT_ATTRIBUTE_MAPPING,
  ELEMENT_TAG_NAME_MAPPING,
} = require('./svgMappings');

const VALID_COMPONENT_CHARS = /[^a-zA-Z0-9_-]/g;
const SPACES_REGEXP = /[\t\r\n\u0085\u2028\u2029]+/g;
const KEBAB_REGEX = /[A-Z\u00C0-\u00D6\u00D8-\u00DE]/g;

function isNumeric(value) {
  return !Number.isNaN(value - parseFloat(value));
}

function replaceSpaces(value) {
  return String(value).replace(SPACES_REGEXP, ' ');
}

function kebabCase(value) {
  return String(value).replace(KEBAB_REGEX, match => `-${match.toLowerCase()}`);
}

function hyphenToCamelCase(value) {
  return value.replace(/-(.)/g, (match, chr) => chr.toUpperCase());
}

function componentNameFromPath(filePath) {
  if (!filePath) {
    return 'SvgComponent';
  }
  const base = path.parse(filePath).name.replace(VALID_COMPONENT_CHARS, '');
  return `Svg${camelcase(base, { pascalCase: true })}`;
}

function attributeName(tagName, key) {
  const lowerCaseKey = key.toLowerCase();
  const mappedElementAttribute =
    ELEMENT_ATTRIBUTE_MAPPING[tagName] &&
    ELEMENT_ATTRIBUTE_MAPPING[tagName][lowerCaseKey];
  const mappedAttribute = ATTRIBUTE_MAPPING[lowerCaseKey];
  if (mappedElementAttribute || mappedAttribute) {
    return mappedElementAttribute || mappedAttribute;
  }

  const kebabKey = kebabCase(key);
  if (kebabKey.startsWith('aria-')) {
    const [aria, ...parts] = kebabKey.split('-');
    return `${aria}-${parts.join('').toLowerCase()}`;
  }
  if (kebabKey.startsWith('data-')) {
    return kebabKey;
  }
  return key;
}

function styleObject(rawStyle) {
  const entries = String(rawStyle).split(';');
  const properties = [];
  entries.forEach(entry => {
    const style = entry.trim();
    const firstColon = style.indexOf(':');
    if (firstColon === -1) {
      return;
    }
    const key = style.substr(0, firstColon).trim().toLowerCase();
    const value = style.substr(firstColon + 1).trim();
    if (!key) {
      return;
    }
    const styleKey = /^-ms-/.test(key)
      ? hyphenToCamelCase(key.substr(1))
      : hyphenToCamelCase(key);
    let styleValue;
    if (isNumeric(value)) {
      styleValue = String(Number(value));
    } else if (/^\d+px$/.test(value)) {
      styleValue = String(Number(value.slice(0, -2)));
    } else {
      styleValue = JSON.stringify(value);
    }
    properties.push(`${JSON.stringify(styleKey)}: ${styleValue}`);
  });
  return `{{${properties.join(', ')}}}`;
}

function attributeValue(key, value) {
  if (Array.isArray(value)) {
    return JSON.stringify(replaceSpaces(value.join(' ')));
  }
  if (key === 'style') {
    return styleObject(value);
  }
  if (isNumeric(value)) {
    return `{${Number(value)}}`;
  }
  return JSON.stringify(replaceSpaces(value));
}

function renderAttributes(tagName, properties) {
  return Object.keys(properties || {})
    .map(key => {
      const name = attributeName(tagName, key);
      return `${name}=${attributeValue(key, properties[key])}`;
    })
    .join(' ');
}

function renderChildren(children) {
  return (children || [])
    .map(child => renderNode(child))
    .filter(Boolean)
    .join('');
}

function renderNode(node) {
  if (!node) {
    return '';
  }
  if (node.type === 'text') {
    if (/^\s+$/.test(node.value)) {
      return '';
    }
    return `{${JSON.stringify(node.value)}}`;
  }
  if (node.type === 'comment') {
    return '';
  }
  if (node.type !== 'element') {
    return renderChildren(node.children);
  }

  const tagName = ELEMENT_TAG_NAME_MAPPING[node.tagName] || node.tagName;
  const attributes = renderAttributes(node.tagName, node.properties);
  const open = attributes ? `<${tagName} ${attributes}` : `<${tagName}`;
  const children = renderChildren(node.children);
  if (!children) {
    return `${open} />`;
  }
  return `${open}>${children}</${tagName}>`;
}

function findRootSvg(tree) {
  const children = tree && tree.children ? tree.children : [];
  return children.find(child => child.type === 'element' && child.tagName === 'svg');
}

function titleMarkup(existingTitle) {
  if (!existingTitle) {
    return '{title ? <title id={titleId}>{title}</title> : null}';
  }

  const properties = Object.assign({}, existingTitle.properties);
  const existingId = properties.id;
  delete properties.id;
  const otherAttributes = renderAttributes('title', properties);
  let idExpression = 'titleId';
  if (existingId != null) {
    const renderedId = attributeValue('id', existingId);
    const idValue = renderedId.startsWith('{')
      ? renderedId.slice(1, -1)
      : renderedId;
    idExpression = `titleId || ${idValue}`;
  }
  const idAttribute = `id={${idExpression}}`;
  const attributes = otherAttributes ? `${idAttribute} ${otherAttributes}` : idAttribute;
  const fallbackChildren = renderChildren(existingTitle.children);
  const fallback = fallbackChildren
    ? `<title ${attributes}>${fallbackChildren}</title>`
    : `<title ${attributes} />`;
  const replacement = `<title ${attributes}>{title}</title>`;
  if (fallbackChildren) {
    return `{title === undefined ? ${fallback} : title ? ${replacement} : null}`;
  }
  return `{title ? ${replacement} : null}`;
}

function renderSvg(svgNode) {
  const properties = Object.assign({}, svgNode.properties);
  delete properties.version;

  const titleIndex = (svgNode.children || []).findIndex(
    child => child.type === 'element' && child.tagName === 'title'
  );
  const existingTitle = titleIndex === -1 ? null : svgNode.children[titleIndex];
  const children = (svgNode.children || [])
    .map((child, index) => (index === titleIndex ? titleMarkup(existingTitle) : renderNode(child)))
    .filter(Boolean);

  if (!existingTitle) {
    children.unshift(titleMarkup(null));
  }

  const attributes = renderAttributes('svg', properties);
  const prefix = attributes ? `<svg ${attributes}` : '<svg';
  return `${prefix} ref={svgRef} aria-labelledby={titleId} {...props}>${children.join('')}</svg>`;
}

function previousExportFrom(source) {
  const text = Buffer.isBuffer(source) ? source.toString('utf8') : String(source || '');
  if (text.startsWith('export ')) {
    return text.trim();
  }
  const exportMatches = text.match(/^module.exports\s*=\s*([\s\S]*)$/);
  return exportMatches ? `export default ${exportMatches[1].trim()}` : null;
}

function createSvgComponentModule(svgSource, filePath, previousExport) {
  const tree = parse(String(svgSource).replace(/\0/g, ''));
  const svgNode = findRootSvg(tree);
  if (!svgNode) {
    throw new Error(`SVG root element not found in ${filePath || 'unknown file'}`);
  }

  const componentName = componentNameFromPath(filePath);
  const exportLines = previousExport
    ? `${previousExport}\nexport { ForwardRef as ReactComponent };`
    : 'export default ForwardRef;';

  return `import * as React from "react";
function ${componentName}({ title, titleId, ...props }, svgRef) {
  return ${renderSvg(svgNode)};
}
const ForwardRef = React.forwardRef(${componentName});
${exportLines}
`;
}

module.exports = {
  componentNameFromPath,
  createSvgComponentModule,
  previousExportFrom,
};
