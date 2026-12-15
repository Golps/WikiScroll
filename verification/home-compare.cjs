'use strict';
// Compare the homepage without retaining any values added at request time.
const {readFileSync}=require('node:fs');
const {createHash}=require('node:crypto');
const {strict:assert}=require('node:assert');
const hash=s=>createHash('sha256').update(s).digest('hex');
(async()=>{
  const file=readFileSync('dist/index.html','utf8');
  assert.ok(hash(file)==='10742941c548cf45d45ac3515c21dedb88800f12a779d0512929c59e81d8dde3');
  const r=await fetch('https://wikiscroll.com/',{redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(20000)});
  assert.ok(r.status===200&&r.headers.get('content-type')?.startsWith('text/html'));
  const raw=await r.text();
  const meta=/<meta name="carto-basemap-key" content="[a-zA-Z0-9_-]{1,200}"\s*\/?>/g;
  const analytics=/<script\b[^>]*\bsrc=["']https:\/\/static\.cloudflareinsights\.com\/[^>"']+["'][^>]*><\/script>/ig;
  const count=(s,re)=>Array.from(s.matchAll(re)).length;
  assert.ok(count(raw,meta)===1&&count(raw,analytics)===1);
  const normal=raw.replace(meta,tag=>tag.replace(/content="[^"]+"/,'content=""')).replace(analytics,'');
  const compact=s=>s.trim().replace(/>\s+</g,'><');
  const info={sameAsChrome:hash(raw)==='614fe85bd37c3940222846f82a5f2bf534258a18079fa666c673168a3e7e473a',mapField:true,beacon:true,exactAfter:normal===file,compactAfter:compact(normal)===compact(file),onlyNewReader:count(normal,/src="\/app\.js\?v=125"/g)===1&&!normal.includes('/app.js?v=124')};
  console.log('HOME_COMPARE',JSON.stringify(info));
  assert.ok(info.compactAfter&&info.onlyNewReader);
})().catch(e=>{console.error(e.name,e.stack?.split('\n').filter(x=>x.includes('home-compare.cjs:')).slice(-2));process.exitCode=1});
