'use strict';
(function() {
  function parseCsv(text) {
    const rows = [];
    let row = [], field = '', quoted = false, closed = false;
    const input = text.replace(/^\uFEFF/,'');
    function finishRow() {
      row.push(field.trim());
      if (row.some(x => x !== '')) rows.push(row);
      row = []; field = ''; closed = false;
    }
    for (let i=0; i<input.length; i++) {
      const c = input[i];
      if (quoted) {
        if (c !== '"') field += c;
        else if (input[i+1] === '"') {field += '"'; i++;}
        else {quoted = false; closed = true;}
      } else if (c === ',') {row.push(field.trim()); field=''; closed=false;}
      else if (c === '\n' || c === '\r') {if (c === '\r' && input[i+1] === '\n') i++; finishRow();}
      else if (c === '"' && !field && !closed) quoted=true;
      else if (closed || c === '"') throw new Error('Invalid quoted field in CSV row ' + (rows.length+1));
      else field += c;
    }
    if (quoted) throw new Error('Unclosed quote in CSV');
    finishRow();
    const headers = rows.shift();
    if (!headers || !rows.length) throw new Error('Supply a header and at least one data row');
    if (headers.includes('') || new Set(headers).size !== headers.length) throw new Error('Blank or duplicate column name');
    return rows.map((r,i) => {
      if (r.length !== headers.length) throw new Error('Incorrect column count in row ' + (i+2));
      return Object.fromEntries(headers.map((k,j) => [k,r[j]]));
    });
  }

  const usesDefectLabel = profile => ['aether_synthetic','aabhas_synthetic','burnin_24f'].includes(profile);

  function compareOutcomes(run, truth) {
    if (run.mode !== 'trajectory') throw new Error('168h outcomes require paired checkpoint screening');
    const signature = r => JSON.stringify([r.lot_id,r.component_id]);
    const expected = new Map(run.results.map(r => [signature(r),r]));
    const errors = {iddq:0,ileak:0,tpd:0};
    const counts = {TP:0,FP:0,TN:0,FN:0};
    const observed = {iddq:0,ileak:0,tpd:0};
    const comparisons = Object.fromEntries(Object.keys(errors).map(c => [c,
      {persistence:0, linear_extrapolation:0, ridge:0, covered:0, width:0}]));
    let earlyFailures = 0;
    let deferred = 0;
    for (const row of truth) {
      const key = signature(row);
      const r = expected.get(key);
      if (!r) throw new Error('Unknown or duplicate outcome for ' + row.component_id);
      expected.delete(key);
      if (r.disposition === 'DEFER') {
        deferred++;
        continue;
      }
      for (const c of Object.keys(errors)) {
        const raw = row[c+'_168h'];
        if (run.profile==='aabhas_synthetic' && Object.hasOwn(row,c+'_168h') &&
            (raw===null || (typeof raw==='string' && raw.trim()===''))) continue;
        if (!['string','number'].includes(typeof raw) || String(raw).trim()==='' || !Number.isFinite(Number(raw)) || Number(raw)<0) throw new Error('Invalid 168h reading for ' + c);
        const actual = Number(raw), f = r.forecasts[c], stats = comparisons[c];
        observed[c]++;
        errors[c] += Math.abs(f.predicted_168h-actual);
        // Earlier receipts have the measured checkpoints but carry no fitted ridge prediction.
        const baselines = f.baselines || {persistence:f.measured_24h,
          linear_extrapolation:Math.max(0,7*f.measured_24h-6*f.measured_0h)};
        for (const name of ['persistence','linear_extrapolation','ridge']) {
          if (!Number.isFinite(baselines[name])) stats[name]=null;
          else if (stats[name]!==null) stats[name]+=Math.abs(baselines[name]-actual);
        }
        stats.covered += Number(f.lower90 <= actual && actual <= f.upper90);
        stats.width += f.upper90-f.lower90;
      }
      let positive;
      if (usesDefectLabel(run.profile)) {
        const flag=String(row.is_defective).toLowerCase();
        if (!['1','0','true','false'].includes(flag)) throw new Error('This family requires is_defective outcomes');
        positive=flag==='1' || flag==='true';
      } else {
        if (![0,1,'0','1'].includes(row.passed_24h) || ![0,1,'0','1'].includes(row.latent_168h_failure)) throw new Error('Outcomes require binary passed_24h and latent_168h_failure');
        if (Number(row.passed_24h) === 0) {
          if (Number(row.latent_168h_failure)) throw new Error('A device failed by 24h cannot have a latent target');
          earlyFailures++; continue;
        }
        positive = Number(row.latent_168h_failure) === 1;
      }
      const flagged = r.disposition !== 'PASS';
      counts[positive ? (flagged ? 'TP':'FN') : (flagged ? 'FP':'TN')]++;
    }
    if (expected.size) throw new Error('Missing outcomes for ' + expected.size + ' screened devices');
    const scored = truth.length-deferred;
    for (const c of Object.keys(errors)) {
      const n=observed[c], stats=comparisons[c];
      errors[c] = n ? errors[c]/n : null;
      for (const name of Object.keys(stats)) if (stats[name]!==null) stats[name]=n ? stats[name]/n : null;
    }
    return {...(deferred ? {deferred,scored} : {}), ...(run.profile==='aabhas_synthetic' ? {observed} : {}),
      forecast_comparison:comparisons,components:truth.length,already_failed_24h:earlyFailures,flagged_means:'MONITOR or REJECT',...counts,mae:errors};
  }
  if (typeof module !== 'undefined' && module.exports) {module.exports={parseCsv,compareOutcomes}; return;}
  const byId = id => document.getElementById(id);
  let records, run, mode, revision = 0, busy = false, sample = false;
  const note = message => {byId('screening-status').textContent = message;};
  function table(headers, rows) {
    const head = byId('csv-preview-thead'), body = byId('csv-preview-tbody');
    head.replaceChildren(); body.replaceChildren();
    for (const h of headers) {const cell=document.createElement('th'); cell.textContent=h; head.append(cell);}
    for (const r of rows) {
      const tr=document.createElement('tr');
      for (const value of r) {const td=document.createElement('td'); td.textContent=value; tr.append(td);}
      body.append(tr);
    }
  }
  window.resetCsvWorkflow = function() {
    revision++; records=null; run=null; busy=false; sample=false;
    byId('screening-profile-controls').hidden=true;
    byId('screening-profile').disabled=false;
    byId('forecast-scorecard').replaceChildren();
    byId('csv-file-input').value=''; byId('truth-input').value='';
    byId('csv-preview-card').style.display='none'; byId('screening-results-actions').hidden=true;
    byId('btn-run-batch-screening').disabled=false; byId('screening-eval').textContent=''; note('');
  };
  async function readEarly(name, source, isSample=false) {
    window.resetCsvWorkflow(); const token=revision;
    try {
      const parsed=parseCsv(await source());
      if (revision!==token) return;
      if (parsed.length>1000) throw new Error('Supply at most 1000 devices per upload');
      records=parsed; sample=isSample;
      mode=Object.hasOwn(records[0],'iddq_0h') ? 'trajectory' : 'snapshot';
      const select=byId('screening-profile');
      select.replaceChildren();
      const choices=mode==='trajectory'
        ? [['unqualified','Unknown family — continue burn-in'],['predicta','PREDICTA framed component family'],
           ['aether_synthetic','AETHER simulated family'],['aabhas_synthetic','Aabhas simulated family'],
           ['burnin_24f','24f burn-in simulated family']]
        : [['calibrated_review','Calibrated review — strong lot evidence may clear a monitor'],['conservative','Conservative — both models must agree to pass'],['reduced_review','Reduced review — 4 of 704 positives passed on the locked test']];
      for (const [value,label] of choices) select.add(new Option(label,value));
      if (sample) select.value=sample;
      byId('screening-profile-controls').hidden=false;
      byId('csv-preview-card').style.display='block'; byId('csv-preview-filename').textContent=name;
      byId('csv-preview-meta').textContent=records.length+' components · '+mode+' screening';
      const keys=Object.keys(records[0]);
      table(keys,records.slice(0,10).map(r=>keys.map(k=>r[k])));
      note((mode==='trajectory' && !sample ? 'Select the device family to enable qualified predictions. Use µA for IDDQ and leakage, and ns for delay. ' : '')+'Preview shows the first '+Math.min(10,records.length)+' rows. Run screening to score all components.');
    } catch(e) {if (revision===token) note(e.message);}
  }
  const examples = {
    predicta: ['lot048','PREDICTA framed lot 048'],
    aether_synthetic: ['aether_lot01','AETHER synthetic lot 01'],
    aabhas_synthetic: ['aabhas_lot192','Aabhas synthetic lot 192'],
    burnin_24f: ['burnin24f_sample','24f synthetic test lot']
  };
  const example = (name,profile='predicta') => '/examples/screening/'+examples[profile][0]+'_'+name+'.csv';
  async function exampleText(name,profile='predicta') {
    const res=await fetch(example(name,profile)); if (!res.ok) throw new Error('Example file unavailable');
    return res.text();
  }
  window.loadScreeningExample=profile=>readEarly(examples[profile][1],()=>exampleText('early',profile),profile);
  window.loadBenchmarkCSV=()=>window.loadScreeningExample('predicta');
  window.loadAetherCSV=()=>window.loadScreeningExample('aether_synthetic');
  window.downloadSampleCSV=()=>{const a=document.createElement('a'); a.href=example('early'); a.download='lot048_early.csv'; a.click();};
  window.handleCsvFileSelect=e=>{const file=e.target.files[0]; if(file) readEarly(file.name,()=>file.text());};
  window.executeBatchScreening=async function() {
    if (!records || busy || run) return;
    busy=true; const token=revision;
    const select=byId('screening-profile'); select.disabled=true;
    const btn=byId('btn-run-batch-screening'); btn.disabled=true; note('Screening '+records.length+' components…');
    try {
      const result=await predictMeasurementBatch({mode,records,profile:select.value},'/screening/lot');
      if (revision!==token) return;
      if (!result.receipt || result.results?.length!==records.length) throw new Error('Incomplete result from inference service');
      run=result;
      const fmt=x=>Number(x).toFixed(2);
      if (mode==='trajectory') {
        table(['Lot','Device','Decision','IDDQ 168h (µA)','Leakage 168h (µA)','Delay 168h (ns)','Evidence'],
          run.results.map(r=>[r.lot_id,r.component_id,r.disposition,...['iddq','ileak','tpd'].map(c=>{
            if (r.disposition==='DEFER') return 'Withheld';
            const f=r.forecasts[c]; return fmt(f.predicted_168h)+' ['+fmt(f.lower90)+', '+fmt(f.upper90)+']';
          }),r.reasons.join('. ') || r.lot_reference_status]));
      } else table(['Lot','Device','Decision','Defect score','Largest measured contributions (log odds)'],run.results.map(r=>[r.lot_id,r.component_id,r.disposition,fmt(r.probability),r.path_evidence.slice(0,3).map(e=>e.feature+' = '+e.value+' ('+fmt(e.log_odds_contribution)+')').join(', ')]));
      note(run.screening_version+' · model '+run.model_sha256.slice(0,12)+' · '+run.profile+'. Screened '+records.length+' components. PASS '+run.counts.PASS+' · MONITOR '+run.counts.MONITOR+' · REJECT '+run.counts.REJECT+(run.counts.DEFER ? ' · DEFER '+run.counts.DEFER+' — continue burn-in' : '')+'.'+(run.outside_training_range.length ? ' Training-range warning for '+run.outside_training_range.length+' lot(s). Forecasts withheld for those lots.' : ''));
      byId('screening-results-actions').hidden=false;
      byId('truth-controls').hidden=mode!=='trajectory'; byId('benchmark-truth').hidden=!sample || run.profile!==sample;
    } catch(e) {if (revision===token) {note(e.message);btn.disabled=false;select.disabled=false;}}
    finally {if (revision===token) busy=false;}
  };
  async function reveal(source) {
    const token=revision, saved=run;
    if (!saved) return;
    try {
      const text=await source(); if (revision!==token) return;
      const m=compareOutcomes(saved,parseCsv(text));
      if (m.scored===0) {
        byId('forecast-scorecard').replaceChildren();
        byId('screening-eval').textContent='All '+m.deferred+' decisions were deferred. No forecasts or detection metrics were issued.';
        return;
      }
      const grid=document.createElement('table');
      grid.className='data-table';
      const heading=grid.createTHead().insertRow();
      for (const label of ['168h forecast','Model MAE','Persistence MAE','Linear extrapolation MAE','Ridge MAE','90% coverage','Mean interval width']) {
        const th=document.createElement('th'); th.textContent=label; heading.append(th);
      }
      const fixed=(value,digits)=>value===null ? 'Unavailable' : value.toFixed(digits);
      const tbody=grid.createTBody();
      for (const [c,label] of [['iddq','IDDQ (µA)'],['ileak','Leakage (µA)'],['tpd','Delay (ns)']]) {
        const f=m.forecast_comparison[c], row=tbody.insertRow();
        for (const value of [m.observed ? label+' · n='+m.observed[c] : label,fixed(m.mae[c],3),fixed(f.persistence,3),fixed(f.linear_extrapolation,3),
          fixed(f.ridge,3),f.covered===null ? 'Unavailable' : (100*f.covered).toFixed(1)+'%',fixed(f.width,3)]) row.insertCell().textContent=value;
      }
      byId('forecast-scorecard').replaceChildren(grid);
      byId('screening-eval').textContent='Compared '+m.components+' outcomes. '+(m.deferred ? m.deferred+' deferred and excluded. ' : '')+(usesDefectLabel(saved.profile) ? 'Labelled devices: ' : m.already_failed_24h+' already failed at 24h. Eligible dies: ')+m.TP+' defects flagged, '+m.FN+' escaped, '+m.FP+' healthy flagged, '+m.TN+' healthy passed. MAE: IDDQ '+fixed(m.mae.iddq,2)+' µA, leakage '+fixed(m.mae.ileak,2)+' µA, delay '+fixed(m.mae.tpd,2)+' ns.';
    } catch(e) {if (revision===token) {byId('forecast-scorecard').replaceChildren(); byId('screening-eval').textContent=e.message;}}
  }
  byId('benchmark-truth').onclick=()=>reveal(()=>exampleText('outcomes',sample));
  byId('truth-input').onchange=e=>{const f=e.target.files[0]; if(f) reveal(()=>f.text());};
  byId('export-screening').onclick=()=>{
    if (!run) return;
    const a=document.createElement('a'); const url=URL.createObjectURL(new Blob([JSON.stringify(run,null,2)],{type:'application/json'}));
    a.href=url; a.download='screening-'+run.receipt.slice(0,12)+'.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  const zone=byId('csv-upload-zone');
  zone.ondragover=e=>e.preventDefault();
  zone.ondrop=e=>{e.preventDefault();const f=e.dataTransfer.files[0]; if(f) readEarly(f.name,()=>f.text());};
})();
