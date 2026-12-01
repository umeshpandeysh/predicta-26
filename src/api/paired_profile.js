'use strict';
const profiles = Object.freeze({
  aether_synthetic: require('../../ml/models/early_screening/aether_synthetic.json'),
  aabhas_synthetic: require('../../ml/models/early_screening/aabhas_synthetic.json'),
  burnin_24f: require('../../ml/models/early_screening/burnin_24f.json')
});

function treeScore(model, values) {
  let score = model.base;
  for (const tree of model.trees) {
    let node = tree[0];
    while (node.length > 1) {
      const [feature, threshold, left, right] = node;
      node = tree[values[feature] <= threshold ? left : right];
    }
    score += node[0];
  }
  return score;
}

function median(values) {
  const sorted = [...values].sort((a,b) => a-b);
  return (sorted[Math.floor((sorted.length-1)/2)] + sorted[Math.floor(sorted.length/2)]) / 2;
}

function observed(row) {
  const last = row.values.slice(3);
  return [...last, ...last.map((v,i) => v-row.values[i])];
}

function reference(rows, profile) {
  const measurements = rows.map(observed);
  return profile.floor.map((floor,i) => {
    const values = measurements.map(r => r[i]);
    const center = median(values);
    return {center, scale:1.4826*median(values.map(v => Math.abs(v-center))) + floor};
  });
}

function score(row, ref, lotSize, profile) {
  const measurements = observed(row);
  const z = measurements.map((v,i) => (v-ref[i].center)/ref[i].scale);
  const features = [...row.values,...measurements.slice(3),...z];
  if (profile.extended_features) {
    for (let i = 0; i < 3; i++) features.push(measurements[3+i] / Math.max(row.values[i], profile.floor[i]));
    for (const [a,b] of [[0,1],[0,2],[1,2],[3,4],[3,5],[4,5]]) features.push(z[a]-z[b]);
  }
  const p = 1/(1+Math.exp(-treeScore(profile.classifier, features)));
  const forecasts = {};
  const reasons = [];
  let measuredFailure = false;
  let forecastFailure = false;
  ['iddq','ileak','tpd'].forEach((c,i) => {
    const model = profile.forecasts[c];
    const last = measurements[i], limit = profile.limits[c];
    const ridge = Math.max(0, last+model.ridge_intercept+model.ridge_coef.reduce((s,w,j)=>s+w*features[j],0));
    const baselines = {persistence:last,linear_extrapolation:Math.max(0,last+6*measurements[3+i]),ridge};
    const point = model.method === 'boosted' ? Math.max(0,last+treeScore(model.model,features)) : baselines[model.method];
    forecasts[c] = {measured_0h:row.values[i], measured_24h:last, predicted_168h:point,
      lower90:Math.max(0,point-model.radius90), upper90:point+model.radius90, baselines, limit,
      predicted_slope:(point-last)/144, safety_slope:(limit-last)/144, lot_z:z[i], lot_delta_z:z[3+i]};
    if (last > limit || point > limit) {
      measuredFailure ||= last > limit;
      forecastFailure ||= point > limit;
      reasons.push(c+' measured or forecast above the '+profile.name+' limit');
    }
  });
  const hardReject = measuredFailure || p > profile.reject_above;
  const disposition = hardReject ? 'REJECT' : forecastFailure || p >= profile.pass_below ? 'MONITOR' : 'PASS';
  const strongest = z.reduce((best,v,i) => Math.abs(v) > Math.abs(z[best]) ? i : best,0);
  const signal = ['IDDQ','leakage','delay'][strongest%3];
  reasons.push(signal+' '+(strongest<3?'24h level':'0–24h change')+' has the largest absolute lot deviation ('+z[strongest].toFixed(2)+').');
  return {component_id:row.component_id,lot_id:row.lot_id,lot_reference_size:lotSize,
    lot_reference_status:'WITHIN_UPLOADED_LOT',disposition,probability:p,forecasts,reasons};
}

module.exports = {profiles,reference,score,median};
