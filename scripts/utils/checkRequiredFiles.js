'use strict';

const fs = require('fs');
const path = require('path');
const chalk = require('react-dev-utils/chalk');

// Avoid react-dev-utils/checkRequiredFiles: it still calls fs.accessSync(file, fs.F_OK),
// which Node.js reports as DEP0176. fs.constants.F_OK is the supported form.
function checkRequiredFiles(files) {
  let currentFilePath;
  try {
    files.forEach(filePath => {
      currentFilePath = filePath;
      fs.accessSync(filePath, fs.constants.F_OK);
    });
    return true;
  } catch (err) {
    const dirName = path.dirname(currentFilePath);
    const fileName = path.basename(currentFilePath);
    console.log(chalk.red('Could not find a required file.'));
    console.log(chalk.red('  Name: ') + chalk.cyan(fileName));
    console.log(chalk.red('  Searched in: ') + chalk.cyan(dirName));
    return false;
  }
}

module.exports = checkRequiredFiles;
