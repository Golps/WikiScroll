import {spawn,spawnSync} from 'node:child_process';
import {createServer} from 'node:http';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {extname,join,resolve,sep} from 'node:path';
import {EventEmitter,once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';

export const chrome=[process.env.CHROME_BIN,'google-chrome','chrome','chromium'].filter(Boolean)
  .find(exe=>spawnSync(exe,['--version'],{timeout:3000,stdio:'ignore'}).status===0);

export async function eventually(get,accept,label,limit=4500){
  const deadline=Date.now()+limit;let value,error;
  while(Date.now()<deadline){
    try{value=await get();if(accept(value))return value;}catch(e){error=e;}
    await sleep(40);
  }
  throw Error(label+': '+JSON.stringify(value)+(error?' ('+error.message+')':''));
}

export async function startBrowser(t,{fixtureScript,intercept}={}){
  const root=resolve('dist');
  const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
  const server=createServer(async(req,res)=>{
    const pathname=new URL(req.url,'http://localhost').pathname;
    const file=resolve(root,'.'+(pathname.endsWith('/')?pathname+'index.html':pathname));
    try{
      if(!file.startsWith(root+sep))throw Error('Not a static asset');
      await intercept?.(req,res,pathname);
      if(res.writableEnded||res.destroyed)return;
      let bytes=await readFile(file);
      if(fixtureScript&&pathname==='/')bytes=bytes.toString('utf8').replace(/<head(?:\s[^>]*)?>/i,head=>head+'<script>'+fixtureScript+'</script>');
      res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-store'}).end(bytes);
    }catch{res.writeHead(404).end();}
  });
  server.listen(0,'127.0.0.1');
  t.after(()=>new Promise(done=>{server.close(done);server.closeAllConnections();}));
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const profile=await mkdtemp(join(tmpdir(),'wikiscroll-browser-'));
  const child=spawn(chrome,['--headless','--disable-gpu','--remote-debugging-port=0','--user-data-dir='+profile,'--disable-background-networking','--no-first-run','about:blank'],{stdio:'ignore'});
  let launchError;
  child.on('error', e=>{launchError=e;});
  t.after(async()=>{if(child.exitCode===null&&!launchError){child.kill();await Promise.race([once(child,'exit'),sleep(2000)]);}await rm(profile,{recursive:true,force:true,maxRetries:4});});
  const targets=await eventually(async()=>{
    if(launchError)throw launchError;
    if(child.exitCode!==null||child.signalCode)throw Error('Chrome exited during startup ('+(child.signalCode||child.exitCode)+')');
    const port=(await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0];
    return (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  },x=>Array.isArray(x)&&x.some(p=>p.type==='page'),'Chrome startup',20000);
  const ws=new WebSocket(targets.find(p=>p.type==='page').webSocketDebuggerUrl);
  t.after(()=>ws.close());
  await once(ws,'open');
  let id=0;const pending=new Map(),exceptions=[],events=new EventEmitter();
  ws.addEventListener('message',({data})=>{
    const msg=JSON.parse(data);
    if(msg.method)events.emit(msg.method,msg.params);
    if(msg.method==='Runtime.exceptionThrown')exceptions.push(msg.params.exceptionDetails.exception?.description||msg.params.exceptionDetails.text);
    if(!msg.id||!pending.has(msg.id))return;
    const {resolve,reject,timer}=pending.get(msg.id);pending.delete(msg.id);clearTimeout(timer);
    msg.error?reject(Error(msg.error.message)):resolve(msg.result);
  });
  const send=(method,params={})=>new Promise((resolve,reject)=>{
    const n=++id;const timer=setTimeout(()=>{pending.delete(n);reject(Error(method+' timed out'));},5000);
    pending.set(n,{resolve,reject,timer});ws.send(JSON.stringify({id:n,method,params}));
  });
  const run=async (expression,{awaitPromise=false}={})=>{
    const r=await send('Runtime.evaluate',{expression,awaitPromise,returnByValue:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
    return r.result?.value;
  };
  await send('Runtime.enable');
  await send('Network.enable');
  return {origin,send,run,events,exceptions};
}
