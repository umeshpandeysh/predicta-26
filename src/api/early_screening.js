'use strict';
const {createHash} = require('node:crypto');
const trajectory = require('../../ml/models/early_screening/trajectory.json');
const snapshot = require('../../ml/models/early_screening/snapshot.json');
const peerModel = require('../../ml/models/early_screening/snapshot_peer.json');
const {PHYSICAL_BOUNDARIES} = require('../ingestion/data_quality_gate');
const family = require('./paired_profile');
const {median} = family;
const {channels, early, limits} = trajectory;
const screeningVersion = 'early-screening-3';
const modelDigest = createHash('sha256').update(JSON.stringify([screeningVersion, trajectory, snapshot, peerModel, family.profiles])).digest('hex');

function number(value, name) {
  if (!['number', 'string'].includes(typeof value) || String(value).trim() === '' || !Number.isFinite(Number(value))) {
    throw new Error('Missing or invalid measurement ' + name);
  }
  return Number(value);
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
    const ridge = Math.max(0, last[i] + model.ridge_intercept +
      model.ridge_coef.reduce((sum, weight, j) => sum + weight * x[j], 0));
    const z = ref && ref[i].scale > 0 ? (last[i]-ref[i].center)/ref[i].scale : null;
    forecasts[c] = {measured_0h:row.values[i], measured_24h:last[i], predicted_168h:point,
      lower90:Math.max(0,point-model.radius90), upper90:point+model.radius90,
      baselines:{persistence:last[i], linear_extrapolation:Math.max(0,last[i]+6*delta[i]), ridge},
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

function evaluateSnapshotModel(model, values) {
  const contributions = model.features.map(() => 0);
  let baseline = model.base;
  const logit = model.trees.reduce((sum,tree) => {
    let node = tree[0];
    baseline += node.at(-1);
    while (node.length > 1) {
      const [feature,threshold,left,right,mean] = node;
      node = tree[values[feature] <= threshold ? left : right];
      contributions[feature] += node.at(-1) - mean;
    }
    return sum + node[0];
  }, model.base);
  const evidence = model.features.map((feature,i) => ({feature,value:values[i],log_odds_contribution:contributions[i]}))
    .sort((a,b)=>Math.abs(b.log_odds_contribution)-Math.abs(a.log_odds_contribution));
  const probability = 1/(1+Math.exp(-logit));
  const disposition = probability < model.pass_below ? 'PASS' : probability > model.reject_above ? 'REJECT' : 'MONITOR';
  return {disposition, probability, baseline_log_odds:baseline, path_evidence:evidence,
    thresholds:{pass_below:model.pass_below,reject_above:model.reject_above}};
}

function snapshotReference(group) {
  if (group.length < peerModel.min_group) return null;
  return snapshot.features.map((_, i) => {
    const values = group.map(row => row.values[i]);
    const center = median(values);
    const scale = median(values.map(v => Math.abs(v - center))) + peerModel.scale_floor[i];
    return {center, scale};
  });
}

function scoreSnapshot(row, groupSize, ref, policy) {
  const single = evaluateSnapshotModel(snapshot, row.values);
  const result = {component_id:row.component_id, lot_id:row.lot_id, lot_reference_size:groupSize};
  if (!ref) return {...result, ...single, model_path:'single_snapshot',
    reasons:['Single-device classifier used because fewer than '+peerModel.min_group+' readings share this lot and checkpoint.']};
  const deviations = row.values.map((v,i) => v-ref[i].center);
  const scaled = deviations.map((v,i) => v/ref[i].scale);
  const peer = evaluateSnapshotModel(peerModel, [...row.values,...deviations,...scaled]);
  const other = peer.path_evidence.splice(12);
  peer.remaining_log_odds_contribution = other.reduce((sum,item)=>sum+item.log_odds_contribution,0);
  const holdDisagreement = policy === 'conservative' ||
    (policy === 'calibrated_review' && peer.probability >= peerModel.review_pass_below);
  const conflict = peer.disposition === 'PASS' &&
    (single.disposition === 'REJECT' || (single.disposition === 'MONITOR' && holdDisagreement));
  return {...result, ...peer, disposition:conflict ? 'MONITOR' : peer.disposition, model_path:'lot_checkpoint',
    single_disposition:single.disposition,
    reasons:[conflict ? 'Lot model passed a device flagged by the single-device model. Inspect the disagreement.' :
      'Compared with the median and dispersion of the same lot at this checkpoint.']};
}

function screenLot(mode, records, profile) {
  if (!['trajectory','snapshot'].includes(mode)) throw new Error('Choose trajectory or snapshot screening');
  if (!Array.isArray(records) || !records.length || records.length > 1000) throw new Error('Supply 1 to 1000 components per upload');
  const paired = mode === 'trajectory';
  profile = profile === undefined ? (paired ? 'unqualified' : 'calibrated_review') : profile;
  if (!(paired ? ['predicta','unqualified',...Object.keys(family.profiles)] : ['conservative','reduced_review','calibrated_review']).includes(profile)) {
    throw new Error('Invalid profile for '+mode+' screening');
  }
  const fitted = Object.hasOwn(family.profiles, profile) ? family.profiles[profile] : null;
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
      let hour;
      if (!paired) {
        hour = number(r.burn_in_hour,'burn_in_hour');
        if (hour < 0 || hour > 24) throw new Error('Screening requires a 0–24h observation');
      }
      const values = fields.map(k => {
        const v = number(r[k],k);
        const range = paired ? {min:0,max:1e12} : PHYSICAL_BOUNDARIES[k];
        if (v < range.min || v > range.max) throw new Error('Out-of-range reading for ' + k);
        return v;
      });
      const group = paired ? lot_id : JSON.stringify([lot_id, hour]);
      const row = {component_id,lot_id,values,group};
      if (!lots.has(group)) lots.set(group,[]);
      lots.get(group).push(row);
      return row;
    } catch(err) { throw new Error('Row ' + (i+2) + ': ' + err.message); }
  });
  const refs = new Map();
  const deferred = new Map();
  const outsideTrainingRange = [];
  for (const [id, group] of lots) {
    if (!paired) {
      refs.set(id, snapshotReference(group));
      continue;
    }
    if (profile === 'unqualified') {
      deferred.set(id, 'No qualified component family selected.');
      continue;
    }
    const model = fitted || trajectory;
    const outside = early.filter((_,i) => {
      const typical = median(group.map(row => row.values[i]));
      return typical < model.support_min[i] || typical > model.support_max[i];
    });
    if (outside.length) {
      outsideTrainingRange.push({lot_id:id, fields:outside});
      deferred.set(id, 'Lot median outside the selected family range for '+outside.join(', ')+'.');
    } else if (fitted && group.length < fitted.min_peers) {
      deferred.set(id, 'Selected profile requires at least '+fitted.min_peers+' devices per lot.');
    } else {
      refs.set(id, fitted ? family.reference(group, fitted) : reference(group));
    }
  }
  const results = rows.map(row => {
    const size = lots.get(row.group).length;
    if (deferred.has(row.group)) {
      return {component_id:row.component_id, lot_id:row.lot_id, disposition:'DEFER',
        lot_reference_size:size, lot_reference_status:'UNQUALIFIED', forecasts:null,
        reasons:[deferred.get(row.group), 'Continue burn-in and remeasure at the next checkpoint.']};
    }
    const ref = refs.get(row.group);
    if (fitted) return family.score(row,ref,size,fitted);
    return paired ? forecast({...row, lot_size:size}, ref) : scoreSnapshot(row, size, ref, profile);
  });
  const counts = {PASS:0,MONITOR:0,REJECT:0};
  if (deferred.size) counts.DEFER = 0;
  for (const r of results) counts[r.disposition]++;
  const receipt = createHash('sha256').update(JSON.stringify([modelDigest,mode,profile,records,results])).digest('hex');
  const revision = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || '';
  return {mode,profile,outside_training_range:outsideTrainingRange,screening_version:screeningVersion, model_sha256:modelDigest,
    source_commit:/^[a-f0-9]{40}$/i.test(revision) ? revision : null, receipt,counts,results};
}
module.exports = {screenLot};

if (require.main === module) {
  try {
    const payload = JSON.parse(require('node:fs').readFileSync(0,'utf8'));
    process.stdout.write(JSON.stringify(screenLot(payload.mode,payload.records,payload.profile)));
  } catch (error) {
    process.stderr.write(error.message);
    process.exitCode = 2;
  }
}
