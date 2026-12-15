'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const [engine,oldSha,newSha,results]=process.argv.slice(2);
for(const sha of [oldSha,newSha])assert.match(sha,/^[a-f0-9]{40}$/);
const data={};
for(const row of fs.readFileSync(results,'utf8').split('\n')){
 if(!/^(RUN|MEASURE|MATCHED|HELD|HOLD_PASS|SEQUENCES|STREAM_REPORT|INTERACTION_REPORT|GUARDS|BATCH_REPORT|EDGE_REPORT|WINDOW_MISSED|COLD_REPORT) \{/.test(row)) continue;
 const i=row.indexOf(' ');(data[row.slice(0,i)]??=[]).push(JSON.parse(row.slice(i+1)));
}
const rows=[],push=t=>rows.push(t);
const version=data.RUN?.[0]?.version||'';
push('## '+(engine==='webkit'?'Mobile WebKit ':'Mobile Chromium ')+version);
push((engine==='webkit'?'Scripted touch drags and browser taps.':'Chrome mobile emulation with browser touch input via CDP.')+' The production builds were served on loopback with fixture articles and images. No physical phone was involved.');
push('');
push('Compared ['+oldSha.slice(0,8)+'](https://github.com/Golps/WikiScroll/commit/'+oldSha+') with ['+newSha.slice(0,8)+'](https://github.com/Golps/WikiScroll/commit/'+newSha+').');
push('');
if(data.MEASURE?.length===2){
 push('### Second left swipe');
 push('The same gesture alternated between builds. The second finger went down on the next article after its title and body were visible and it was within 80 CSS pixels of its landing. Half the trials started on photos. Each success had to move that article on the first drag event and end on the following one, with no saves or refreshes.');
 push('');
 push('| Build | Accepted | Median from release | Median from visible | 95th percentile from visible | Worst observed from visible |');
 push('|---|---:|---:|---:|---:|---:|');
 for(const v of data.MEASURE)push('| '+v.name+' | '+v.accepted+'/'+v.n+' | '+v.afterRelease[0]+' ms | '+v.gap[0]+' ms | '+v.gap[1]+' ms | '+v.gap[2]+' ms |');
 push('');
 push('Ready means the first observed unlocked frame on the incoming article or its first accepted drag movement, whichever came first. Times include input sampling. These describe this runner and fixture.');
 push('');
 push('### Recorded examples');
 push('Article IDs below are synthetic. Each time is relative to release of the first swipe.');
 push('');
 push('| Build | Surface | First → next → following | Next readable | New touch | First movement accepted | Final article |');
 push('|---|---|---|---:|---:|---|---|');
 for(const surface of ['text','photo'])for(const name of ['baseline','candidate']){
   const z=data.MATCHED.find(x=>x.name===name&&x.surface===surface&&x.priorLocked);
   if(z)push('| '+name+' | '+surface+' | '+z.ids.join(' → ')+' | '+z.visible+' ms | '+z.contact+' ms | '+(z.firstMoveBound?'yes':'no')+' | '+z.reader+' |');
 }
 push('');
}
if(data.HOLD_PASS){
 push('### Held second gestures');
 push('The second finger dragged B while both old animations were active and stayed down past the duration plus 500 ms. The test checked B’s position, the incoming article’s identity, the third card and save counts. '+(engine==='chromium'?'Chrome also verified native pointer capture through the hold.':'WebKit did not expose native pointer capture for scripted drags.'));
 push('');
 push('| Surface | First animation | Release | A → B → C | B drag after deadline | Final article | Skips | Saves |');
 push('|---|---|---|---|---:|---|---:|---:|');
 for(const h of data.HELD)push('| '+h.surface+' | '+(h.paused?'paused':'normal')+' | '+h.how+' | '+h.ids.join(' → ')+' | '+h.late.x+' px | '+h.extra.cur+' | '+h.skips+' | '+(h.saves.join(', ')||'0')+' |');
 if(data.WINDOW_MISSED?.length)push('\n'+data.WINDOW_MISSED.length+' runs reached the card too late to start the hold and are excluded. Each was checked for an ordinary single skip and repeated while both animations were active.');
 push('');
}
push('### Additional checks');
push('');
for(const q of data.SEQUENCES||[])push('- '+q.taken+'/'+q.attempts+' follow-up contacts tracked in '+q.n+' sequences, including right swipes and cancellations. Maximum measured position discontinuity at the handoff was '+q.maxJump.toFixed(3)+' CSS pixels.');
for(const q of data.STREAM_REPORT||[])push('- '+q.advance+' advances through history pruning. '+q.saves+' saves including '+q.controls+' button taps, '+q.cancels+' cancellations and '+q.missed+' missed advances.');
for(const q of data.INTERACTION_REPORT||[])push('- '+q.n+' matched photo and button interactions across both builds. '+q.lost.length+' lost activations relative to the baseline.');
for(const q of data.GUARDS||[])push('- '+q.n+' swipe and refresh boundary cases, '+q.failures.length+' flagged.');
for(const q of data.BATCH_REPORT||[])push('- '+q.scenarios+' scrolling and lifecycle cases, '+q.failures.length+' flagged.');
for(const q of data.COLD_REPORT||[]){
 const baseline=q.result.filter(r=>r.name==='baseline'),candidate=q.result.filter(r=>r.name==='candidate');
 const measures=candidate.filter(r=>!r.profile).map(r=>r.gestureMs);
 push('- Cold third-card check. The existing excerpt fitter adjusted the rendered lines on '+baseline.filter(r=>r.changed).length+'/'+baseline.length+' baseline and '+candidate.filter(r=>r.changed).length+'/'+candidate.length+' candidate runs. The article identity and source text stayed fixed. The held-drag test above used an already fitted third card and checked its displayed lines too.');
 push('- The two input handlers together took '+Math.min(...measures).toFixed(1)+' to '+Math.max(...measures).toFixed(1)+' ms in '+measures.length+' cold trial samples. This includes synchronous layout and excludes the test input delay between events.');
}
for(const q of data.EDGE_REPORT||[])push('- Controls, double taps, delayed supply, source switching, reduced motion and foldable widths. '+q.failures.length+' flagged.');
push('');
push('See each job step for full traces and assertions. Only a passing job should be used for review.');
fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,rows.join('\n')+'\n');
