const fs=require('node:fs/promises'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const digest=b=>createHash('sha256').update(b).digest('hex');
async function body(path) {
 const r=await fetch('https://wikiscroll.com'+path,{headers:{Accept:path==='/'?'text/html':'*/*'},redirect:'error',signal:AbortSignal.timeout(16000)});
 assert.equal(r.status,200);const b=Buffer.from(await r.arrayBuffer());assert.ok(b.length<4e6);return b;
}
(async()=>{
 const actual=await body('/'),html=actual.toString('utf8'),built=await fs.readFile('dist/index.html','utf8');
 const map=/<meta name="carto-basemap-key" content="[A-Za-z0-9_-]{1,200}">/g;
 const start=html.replace(map,'<meta name="carto-basemap-key" content="">');
 let left=0,right=0;
 while(left<built.length&&start[left]===built[left])left++;
 while(right<built.length-left&&start[start.length-1-right]===built[built.length-1-right])right++;
 const delta=start.slice(left,start.length-right), beacon=/<script\s+[^>]*\bsrc="https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js(?:\/[A-Za-z0-9_-]+)?"[^>]*><\/script>/gi;
 const inserted=(start.match(beacon)||[]);
 const names=t=>Array.from(t.matchAll(/(?:^|\s)([a-zA-Z_:.-]+)(?:=(?:"[^"]*"|'[^']*'))?(?=\s|>)/g),m=>m[1]).filter(n=>/^(?:defer|src|async|integrity|data-cf-beacon|crossorigin|referrerpolicy|data-cfasync|nonce|type)$/.test(n));
 const benign=inserted.every(t=>/^<script(?:\s+(?:defer|async|(?:src|integrity|data-cf-beacon|crossorigin|referrerpolicy|data-cfasync|nonce|type)=(?:"[^"]*"|'[^']*')))+\s*><\/script>$/.test(t)&&t.includes('data-cf-beacon='));
 let normalized=start.replace(beacon,'');
 if(normalized!==built)for(const pad of ['\n','\r\n',' ']){if(start.replace(new RegExp(beacon.source+pad,'gi'),'')===built){normalized=built;break}}
 const local=Array.from(delta.matchAll(/<\/?(script|meta|body|html|div|a|span|link|style|noscript|head)(?=\s|>)/gi),m=>m[1]);
 console.log('MARKUP',JSON.stringify({insertAt:left,end:right,original:built.length,added:delta.length,local,onlyInsertion:left+right===built.length,beacons:inserted.length,attrs:inserted.map(names),sizes:inserted.map(x=>x.length),onlyExpectedAttributes:benign,whitespaceTail:/\s$/.test(delta),containsCDN:delta.includes('/cdn-cgi/'),email:delta.includes('email-protection'),comment:delta.includes('<!--')}));
 const v={publicDigest:digest(actual),browser:digest(actual)==='f62c3398d1e0eb5ce629e5f0afb6aba945f1692219c3073a3594a763d1ada9db',carto:(html.match(map)||[]).length,analytics:(html.match(beacon)||[]).length,equal:normalized===built,delta:normalized.length-built.length,normalized:digest(normalized),built:digest(built)};
 console.log('HOME_MATCH',JSON.stringify(v));assert.ok(v.equal&&benign&&v.carto===1&&v.analytics===1,'unexpected Worker HTML');
 for(const [url,path] of [['/app.js?v=126','dist/app.js'],['/sw.js','dist/sw.js']]){
   const buf=await body(url);
   assert.ok(buf.equals(await fs.readFile(path)),'asset mismatch');
   console.log('ASSET_MATCH',JSON.stringify({url,bytes:buf.length,hash:digest(buf)}));
 }
})().catch(e=>{console.error(e.name, e.message.slice(0,74));process.exitCode=1});
