'use strict';
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const {launchTestBrowser} = require('./launch_test_browser');
process.env.NODE_ENV = 'test';
process.env.ALLOW_IN_MEMORY_DEMO = 'true';
const {handleApiRequest} = require('../src/api/server');
const root=path.resolve(__dirname,'..');
async function main() {
  const server=http.createServer((req,res)=>{
    const url=new URL(req.url,'http://localhost');
    if (url.pathname.startsWith('/api/')) return handleApiRequest(req,res);
    const file=path.resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
    if (!file.startsWith(root+path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {res.writeHead(404).end();return;}
    res.setHeader('Content-Type',({'.js':'application/javascript','.css':'text/css','.html':'text/html','.csv':'text/csv'})[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  let browser;
  try {
    browser = await launchTestBrowser();
    const page=await browser.newPage();
    const calls=[];
    await page.setRequestInterception(true);
    page.on('request',req=>{
      if (!req.url().startsWith(base) && !req.url().startsWith('data:')) return req.abort();
      if (req.url().endsWith('/screening/lot')) calls.push(JSON.parse(req.postData()));
      req.continue();
    });
    await page.goto(base,{waitUntil:'domcontentloaded'});
    await page.evaluate(()=>{window.switchPage('page-screening');window.toggleScreeningMode('csv');});
    const upload=await page.$('#csv-file-input');
    await upload.uploadFile(path.join(root,'examples/screening/lot048_early.csv'));
    await page.waitForFunction(()=>document.querySelector('#csv-preview-meta').textContent.includes('100 components'));
    assert.equal(await page.$eval('#screening-profile',el=>el.value),'unqualified');
    await page.select('#screening-profile','predicta');
    await page.$eval('#btn-run-batch-screening',b=>b.click());
    await page.waitForFunction(()=>!document.querySelector('#screening-results-actions').hidden);
    assert.equal(calls.length,1);
    assert.equal(calls[0].records.length,100);
    assert.ok(calls[0].records.every(r=>Object.keys(r).every(k=>/^(component_id|lot_id|(iddq|ileak|tpd)_(0|24)h)$/.test(k))));
    assert.equal(await page.$$eval('#csv-preview-tbody tr',rows=>rows.length),100);
    assert.match(await page.$eval('#screening-status',el=>el.textContent),/REJECT 2/);
    await (await page.$('#truth-input')).uploadFile(path.join(root,'examples/screening/lot048_outcomes.csv'));
    await page.waitForFunction(()=>document.querySelector('#screening-eval').textContent.includes('2 defects flagged, 0 escaped'));
    assert.equal(await page.$$eval('#forecast-scorecard tbody tr',rows=>rows.length),3);
    assert.equal(calls[0].profile,'predicta');
    assert.equal(calls.length,1);
    await page.evaluate(()=>window.resetCsvWorkflow());
    assert.ok(await page.$eval('#screening-results-actions',el=>el.hidden));
    await page.evaluate(()=>window.loadAetherCSV());
    await page.waitForFunction(()=>document.querySelector('#screening-profile').value==='aether_synthetic');
    await page.$eval('#btn-run-batch-screening',b=>b.click());
    await page.waitForFunction(()=>!document.querySelector('#screening-results-actions').hidden);
    await page.$eval('#benchmark-truth',b=>b.click());
    await page.waitForFunction(()=>document.querySelector('#screening-eval').textContent.includes('Labelled devices'));
    assert.equal(calls[1].profile,'aether_synthetic');
    assert.equal(await page.$$eval('#forecast-scorecard tbody tr',rows=>rows.length),3);
    await page.evaluate(()=>window.resetCsvWorkflow());
    await (await page.$('#csv-file-input')).uploadFile(path.join(root,'examples/screening/lot048_early.csv'));
    await page.waitForFunction(()=>document.querySelector('#screening-profile').value==='unqualified');
    await page.$eval('#btn-run-batch-screening',button=>button.click());
    await page.waitForFunction(()=>document.querySelector('#screening-status').textContent.includes('DEFER 100'));
    assert.equal(await page.$$eval('#csv-preview-tbody tr',rows=>rows.filter(row=>row.textContent.includes('Withheld')).length),100);
    await (await page.$('#truth-input')).uploadFile(path.join(root,'examples/screening/lot048_outcomes.csv'));
    await page.waitForFunction(()=>document.querySelector('#screening-eval').textContent.includes('All 100 decisions were deferred'));
    assert.equal(await page.$$eval('#forecast-scorecard tbody tr',rows=>rows.length),0);
    for (const profile of ['aabhas_synthetic','burnin_24f']) {
      await page.select('#screening-example',profile);
      await page.$eval('button[onclick*="window.loadScreeningExample"]',button=>button.click());
      await page.waitForFunction(value=>document.querySelector('#screening-profile').value===value,{},profile);
      await page.$eval('#btn-run-batch-screening',button=>button.click());
      await page.waitForFunction(()=>!document.querySelector('#screening-results-actions').hidden);
      await page.$eval('#benchmark-truth',button=>button.click());
      await page.waitForFunction(()=>document.querySelector('#screening-eval').textContent.includes('Labelled devices'));
      assert.equal(await page.$$eval('#forecast-scorecard tbody tr',rows=>rows.length),3);
    }
    const response=await fetch(base+'/api/components/NO-SUCH-COMPONENT');
    assert.equal(response.status,404);
    console.log('Blind lot file upload, scoring, reveal, reset and unknown-device lookup passed in '+await browser.version());
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve=>server.close(resolve));
  }
}
main().catch(err=>{console.error(err);process.exitCode=1;});
