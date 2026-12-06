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
    const reportPath='/examples/screening/framed_v2_seed_20261205.json';
    const metrics=JSON.parse(fs.readFileSync(path.join(root,reportPath),'utf8')).trajectory;
    const homeValues=await page.$$eval('.retest-cards strong',nodes=>nodes.map(n=>n.textContent));
    assert.deepEqual(homeValues,[metrics.components.toLocaleString('en-US'),metrics.TP+' of '+(metrics.TP+metrics.FN),
      String(metrics.FN),metrics.FP+' of '+(metrics.FP+metrics.TN).toLocaleString('en-US')]);
    await page.click('a[href="#validation"]');
    await page.waitForSelector('#paired-validation-heading',{visible:true});
    const reportLink=await page.$eval('#adv-tab-validation a[download]',a=>a.getAttribute('href'));
    assert.equal(reportLink,reportPath);
    const reportResponse=await fetch(base+reportLink);
    assert.ok(reportResponse.ok);
    assert.deepEqual((await reportResponse.json()).trajectory,metrics);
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
    await (await page.$('#csv-file-input')).uploadFile(path.join(root,'examples/screening/lot048_early.csv'));
    await page.waitForFunction(()=>document.querySelector('#screening-profile').value==='unqualified');
    await page.$eval('#btn-run-batch-screening',button=>button.click());
    await page.waitForFunction(()=>document.querySelector('#screening-status').textContent.includes('DEFER 100'));
    assert.equal(await page.$$eval('#csv-preview-tbody tr',rows=>rows.filter(row=>row.textContent.includes('Withheld')).length),100);
    await (await page.$('#truth-input')).uploadFile(path.join(root,'examples/screening/lot048_outcomes.csv'));
    await page.waitForFunction(()=>document.querySelector('#screening-eval').textContent.includes('All 100 decisions were deferred'));
    assert.equal(await page.$$eval('#forecast-scorecard tbody tr',rows=>rows.length),0);
    await page.setViewport({width:390,height:844,isMobile:true});
    await page.click('#tab-screening-manual');
    await page.click('#tab-screening-csv');
    assert.equal(await page.$eval('#tab-screening-csv',el=>el.getAttribute('aria-pressed')),'true');
    const options = await page.$$eval('#screening-example option',items=>items.map(item=>item.text));
    assert.deepEqual(options,['PREDICTA framed lot 048','PREDICTA framed lot 043','PREDICTA framed lot 050']);
    for (const [lot, defects] of [['048',2],['043',3],['050',6]]) {
      await page.select('#screening-example','lot'+lot);
      await page.$eval('button[onclick*="window.loadScreeningExample"]',button=>button.click());
      await page.waitForFunction(id=>document.querySelector('#csv-preview-filename').textContent===id+'_early.csv' &&
        document.querySelector('#screening-profile').value==='predicta',{},'lot'+lot);
      assert.deepEqual(await page.$$eval('#screening-profile option',items=>items.map(item=>item.value)),['unqualified','predicta']);
      await page.$eval('#btn-run-batch-screening',button=>button.click());
      await page.waitForFunction(()=>!document.querySelector('#screening-results-actions').hidden);
      // Changing the menu must not change which outcomes are joined to the saved predictions.
      await page.select('#screening-example',lot==='048'?'lot043':'lot048');
      await page.$eval('#benchmark-truth',button=>button.click());
      await page.waitForFunction(n=>document.querySelector('#screening-eval').textContent.includes(n+' defects flagged, 0 escaped'),{},defects);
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
