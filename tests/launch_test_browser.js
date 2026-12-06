'use strict';
const fs = require('node:fs');
const puppeteer = require('puppeteer-core');

async function launchTestBrowser() {
  if (process.platform === 'linux' && !process.env.BROWSER_PATH) {
    const {default: chromium} = await import('@sparticuz/chromium');
    return puppeteer.launch({
      executablePath: await chromium.executablePath(),
      args: chromium.args,
      headless: true,
      pipe: true
    });
  }

  const candidates = [
    process.env.BROWSER_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  ];
  const executablePath = candidates.find(candidate => candidate && fs.existsSync(candidate));
  if (!executablePath) throw new Error('Set BROWSER_PATH to an installed Chrome or Edge executable');
  return puppeteer.launch({
    executablePath, headless: true, pipe: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
}
module.exports = {launchTestBrowser};
