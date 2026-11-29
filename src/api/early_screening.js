'use strict';
const {createHash} = require('node:crypto');
const trajectory = require('../../ml/models/early_screening/trajectory.json');
const snapshot = require('../../ml/models/early_screening/snapshot.json');
const {PHYSICAL_BOUNDARIES} = require('../ingestion/data_quality_gate');
const {channels, early} = trajectory;
const limits = {iddq: 5000, ileak: 500, tpd: 250};
const modelDigest = createHash('sha256').update(JSON.stringify([trajectory, snapshot])).digest('hex');

function number(value, name) {
  if (!['number', 'string'].includes(typeof value) || String(value).trim() === '' || !Number.isFinite(Number(value))) {
    throw new Error('Missing or invalid measurement ' + name);
  }
  return Number(value);
}

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  return (s[Math.floor((s.length-1)/2)] + s[Math.floor(s.length/2)]) / 2;
}

function reference(rows) {
  if (rows.length < 8) return null;
  return channels.map((c, i) => {
    const values = rows.map(r => r.values[i+3]);
    const center = median(values);
    return {center, scale: 1.4826 * median(values.map(x => Math.abs(x-center)))};
  });
}

function forecast(row, ref) {
  const last = row.values.slice(3);
  const delta = last.map((x,i) => x-row.values[i]);
  const x = [...last, ...delta, ...delta.map(x => Math.max(0,x))].map((v,i) => (v-trajectory.center[i])/trajectory.scale[i]);
  const riskIndex = 1 / (1 + Math.exp(-(Math.max(0,delta[0])/100 + Math.max(0,delta[1])/10 + Math.max(0,delta[2])/10)));
  const forecasts = {};
  const reasons = [];
  const review = [];
  channels.forEach((c,i) => {
    const model = trajectory.forecasts[c];
    const point = Math.max(0,last[i] + model.intercept + model.coef.reduce((s,w,j) => s+w*x[j],0));
    const z = ref && ref[i].scale > 0 ? (last[i]-ref[i].center)/ref[i].scale : null;
    forecasts[c] = {measured_0h:row.values[i], measured_24h:last[i], predicted_168h:point,
      lower90:Math.max(0,point-model.radius90), upper90:point+model.radius90,
      limit:limits[c], predicted_slope:(point-last[i])/144, safety_slope:(limits[c]-last[i])/144, lot_z:z};
    if (last[i] > limits[c]) reasons.push(c + ' exceeds its 24h limit');
    else if (point > limits[c]) reasons.push(c + ' forecast exceeds its 168h limit');
    if (z !== null && z > 3.5) review.push(c + ' is high relative to its lot at 24h');
  });
  if (riskIndex >= .90) reasons.push('Early positive drift exceeds the validated 0.90 index threshold');
  const disposition = reasons.length ? 'REJECT' : review.length ? 'MONITOR' : 'PASS';
  return {component_id:row.component_id, lot_id:row.lot_id, disposition, drift_index:riskIndex, forecasts,
    lot_reference_size:row.lot_size, reasons:[...reasons,...review],
    lot_reference_status:ref ? 'WITHIN_UPLOADED_LOT' : 'INSUFFICIENT_LOT_SIZE'};
}

function scoreSnapshot(row) {
  const contributions = snapshot.features.map(() => 0);
  let baseline = snapshot.base;
  const logit = snapshot.trees.reduce((sum,tree) => {
    let node = tree[0];
    baseline += node.at(-1);
    while (node.length > 1) {
      const [feature,threshold,left,right,mean] = node;
      node = tree[row.values[feature] <= threshold ? left : right];
      contributions[feature] += node.at(-1) - mean;
    }
    return sum + node[0];
  }, snapshot.base);
  const evidence = snapshot.features.map((feature,i) => ({feature,value:row.values[i],log_odds_contribution:contributions[i]}))
    .sort((a,b)=>Math.abs(b.log_odds_contribution)-Math.abs(a.log_odds_contribution));
  const probability = 1/(1+Math.exp(-logit));
  const disposition = probability < snapshot.pass_below ? 'PASS' : probability > snapshot.reject_above ? 'REJECT' : 'MONITOR';
  return {component_id:row.component_id, lot_id:row.lot_id, disposition, probability,
    baseline_log_odds:baseline, path_evidence:evidence,
    thresholds:{pass_below:snapshot.pass_below,reject_above:snapshot.reject_above},
    reasons:['Composite ATE defect score compared with thresholds calibrated on reserved lots']};
}

function screenLot(mode, records) {
  if (!['trajectory','snapshot'].includes(mode)) throw new Error('Choose trajectory or snapshot screening');
  if (!Array.isArray(records) || !records.length || records.length > 1000) throw new Error('Supply 1 to 1000 components per upload');
  const paired = mode === 'trajectory';
  const fields = paired ? early : snapshot.features;
  const allowed = new Set(['component_id','lot_id',...fields,...(paired ? [] : ['burn_in_hour'])]);
  const lots = new Map();
  const seen = new Set();
  const rows = records.map((r,i) => {
    try {
      if (!r || typeof r !== 'object' || Array.isArray(r)) throw new Error('Expected a record');
      for (const k of Object.keys(r)) if (!allowed.has(k)) throw new Error('Unexpected column ' + k + ' in early inputs');
      const ids = ['component_id','lot_id'].map(k => {
        if (typeof r[k] !== 'string' || !r[k].trim() || r[k].trim().length > 128) throw new Error('Invalid ' + k);
        return r[k].trim();
      });
      const [component_id, lot_id] = ids;
      const key = JSON.stringify(ids);
      if (seen.has(key)) throw new Error('Repeated component within lot');
      seen.add(key);
      if (!paired) {
        const hour = number(r.burn_in_hour,'burn_in_hour');
        if (hour < 0 || hour > 24) throw new Error('Screening requires a 0–24h observation');
      }
      const values = fields.map(k => {
        const v = number(r[k],k);
        const range = paired ? {min:0,max:1e12} : PHYSICAL_BOUNDARIES[k];
        if (v < range.min || v > range.max) throw new Error('Out-of-range reading for ' + k);
        return v;
      });
      const row = {component_id,lot_id,values};
      if (!lots.has(lot_id)) lots.set(lot_id,[]);
      lots.get(lot_id).push(row);
      return row;
    } catch(err) { throw new Error('Row ' + (i+2) + ': ' + err.message); }
  });
  const refs = new Map(paired ? [...lots].map(([id,group]) => [id,reference(group)]) : []);
  const results = rows.map(r => paired ? forecast({...r,lot_size:lots.get(r.lot_id).length},refs.get(r.lot_id)) : scoreSnapshot(r));
  const counts = {PASS:0,MONITOR:0,REJECT:0};
  for (const r of results) counts[r.disposition]++;
  const receipt = createHash('sha256').update(JSON.stringify([modelDigest,mode,records,results])).digest('hex');
  return {mode,model_sha256:modelDigest,receipt,counts,results};
}
module.exports = {screenLot};

if (require.main === module) {
  try {
    const payload = JSON.parse(require('node:fs').readFileSync(0,'utf8'));
    process.stdout.write(JSON.stringify(screenLot(payload.mode,payload.records)));
  } catch (error) {
    process.stderr.write(error.message);
    process.exitCode = 2;
  }
}
