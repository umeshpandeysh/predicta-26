'use strict';
// Exercise the shipped scoring and outcome-comparison code on every eligible held-out row.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const root = require('node:path').resolve(__dirname,'..');
const read = name => fs.readFileSync(root+'/'+name,'utf8');
const {parseCsv, compareOutcomes} = require('../screening-workflow');
const {screenLot} = require('../src/api/early_screening');
const {evaluateComponentState} = require('../src/evaluation/latent_trajectory');
const validation = require('../ml/models/early_screening/validation.json');
const features = validation.snapshot.features;
const {values: options} = require('node:util').parseArgs({options: {
  v2: {type: 'boolean'}, write: {type: 'boolean'}, 'v2-file': {type: 'string'}
}});
const freshFile = options['v2-file'];
if (freshFile !== undefined && (!freshFile || options.write || options.v2)) {
  throw new Error('Use --v2-file PATH alone to print results for a fresh draw.');
}
const groups = new Map();
function group(id,r) {
  if (!groups.has(id)) groups.set(id,[]);
  groups.get(id).push(r);
}
const snapshot = {positive:{PASS:0,MONITOR:0,REJECT:0},negative:{PASS:0,MONITOR:0,REJECT:0}};
for (const row of parseCsv(read('ml/data/processed/test.csv'))) {
  if (Number(row.burn_in_hour)>=0 && Number(row.burn_in_hour)<=24) group(row.lot_id,row);
}
const reduced = structuredClone(snapshot);
const calibrated = structuredClone(snapshot);
for (const rows of groups.values()) {
  const input=rows.map(r=>({lot_id:r.lot_id,component_id:r.test_id,burn_in_hour:r.burn_in_hour,
    ...Object.fromEntries(features.map(f=>[f,r[f]]))}));
  for (const [profile, counts] of [['conservative',snapshot],['reduced_review',reduced],[undefined,calibrated]]) {
    const {results} = screenLot('snapshot',input,profile);
    results.forEach((r,i)=>{
    const t=rows[i];
    counts[t.result==='FAIL' || t.is_latent==='1' || t.defect_type!=='NORMAL' ? 'positive':'negative'][r.disposition]++;
    });
  }
}
assert.deepEqual(snapshot,validation.snapshot.test);
assert.deepEqual(reduced,validation.snapshot.reduced_review_test);
assert.deepEqual(calibrated,validation.snapshot.calibrated_review_test);
groups.clear();
const isGenerated = options.v2 || freshFile !== undefined;
const sourcePath = isGenerated
  ? 'data/synthetic/generated/semiconductor_synthetic_v2_full.csv'
  : 'data/synthetic/semiconductor_synthetic_full.csv';
const source = freshFile === undefined ? read(sourcePath) : fs.readFileSync(freshFile, 'utf8');
const allowed=new Set(require('../ml/data/split_manifest.json').lots.test);
const chips=new Map();
for (const row of parseCsv(source)) {
  if (!isGenerated && !allowed.has(row.lot_id)) continue;
  if (isGenerated) assert.equal(row.generation_version,'0.2');
  if (!chips.has(row.component_id)) chips.set(row.component_id,{});
  chips.get(row.component_id)[row.burn_in_hour]=row;
}
const keys=['iddq','ileak','tpd'];
const outcomes=[];
for (const [component_id,h] of chips) {
  const lot_id=h[0].lot_id;
  const row={component_id,lot_id};
  const truth={component_id,lot_id};
  for (const c of keys) {
    for (const t of [0,24]) row[c+'_'+t+'h']=h[t][c];
    truth[c+'_168h']=h[168][c];
  }
  const target=evaluateComponentState(h[24],h[168]);
  truth.passed_24h=Number(target.state_24h==='PASS');
  truth.latent_168h_failure=Number(target.latent_168h_failure);
  group(lot_id,row); outcomes.push(truth);
}
const results=[...groups.values()].flatMap(rows=>screenLot('trajectory',rows,'predicta').results);
const trajectory=compareOutcomes({mode:'trajectory',results},outcomes);
if (!isGenerated) {
  for (const c of keys) assert.ok(Math.abs(trajectory.mae[c]-validation.trajectory.forecasts[c].test_mae)<1e-8);
}
const counts={};
for (const r of results) counts[r.disposition]=(counts[r.disposition]||0)+1;
const report = isGenerated
  ? {dataset_sha256:require('node:crypto').createHash('sha256').update(source).digest('hex'),trajectory,trajectory_dispositions:counts}
  : {snapshot,trajectory,trajectory_dispositions:counts};
if (freshFile !== undefined) {
  const decisions = new Map(results.map(r => [r.component_id, r.disposition]));
  const eligible = {healthy: {PASS: 0, MONITOR: 0, REJECT: 0, DEFER: 0},
                    defective: {PASS: 0, MONITOR: 0, REJECT: 0, DEFER: 0}};
  for (const row of outcomes) {
    if (row.passed_24h) {
      const group = row.latent_168h_failure ? eligible.defective : eligible.healthy;
      group[decisions.get(row.component_id)]++;
    }
  }
  report.eligible_dispositions = eligible;
}
const output = root + '/ml/models/early_screening/' + (isGenerated ? 'generated_v2_validation.json' : 'runtime_validation.json');
if (options.write) fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');
else if (freshFile === undefined) assert.deepEqual(report,JSON.parse(fs.readFileSync(output,'utf8')));
console.log(JSON.stringify(report,null,2));
