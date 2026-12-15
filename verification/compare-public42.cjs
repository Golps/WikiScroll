const fs=require('node:fs/promises'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const digest=b=>createHash('sha256').update(b).digest('hex');
async function body(path) {
 const r=await fetch('https://wikiscroll.com'+path,{headers:{Accept:path==='/'?'text/html':'*/*'},redirect:'error',signal:AbortSignal.timeout(16000)});
 assert.equal(r.status,200);const b=Buffer.from(await r.arrayBuffer());assert.ok(b.length<4e6);return b;
}
(async()=>{
 const actual=await body('/'),html=actual.toString('utf8'),built=await fs.readFile('dist/index.html','utf8');
 const map=/<meta name="carto-basemap-key" content="[A-Za-z0-9_-]{1,200}">/g;
 const beacon=/<script defer src="https:\/\/static.cloudflareinsights.com\/beacon.min.js" data-cf-beacon='\{"token":"[a-f0-9]{32}"\}'><\/script>/gi;
 const normalized=html.replace(map,'<meta name="carto-basemap-key" content="">').replace(beacon,'');
 const v={publicDigest:digest(actual),browser:digest(actual)==='f62c3398d1e0eb5ce629e5f0afb6aba945f1692219c3073a3594a763d1ada9db',carto:(html.match(map)||[]).length,analytics:(html.match(beacon)||[]).length,equal:normalized===built,delta:normalized.length-built.length,normalized:digest(normalized),built:digest(built)};
 console.log('HOME_MATCH',JSON.stringify(v));assert.ok(v.equal&&v.carto<=1&&v.analytics<=1,'unexpected Worker HTML');
 for(const [url,path] of [['/app.js?v=126','dist/app.js'],['/sw.js','dist/sw.js']]){
   const buf=await body(url);
   assert.ok(buf.equals(await fs.readFile(path)),'asset mismatch');
   console.log('ASSET_MATCH',JSON.stringify({url,bytes:buf.length,hash:digest(buf)}));
 }
})().catch(e=>{console.error(e.name, e.message.slice(0,74));process.exitCode=1});
