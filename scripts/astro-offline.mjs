import {readdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {transform} from 'esbuild';

// es2021 is the newest syntax these scripts use; a later target could add newer.
export const minifyScript=source=>transform(source,{minify:true,charset:'utf8',legalComments:'none',target:'es2021'}).then(result=>result.code);

// Minify the reader's scripts, which public/ keeps readable. Then compile the
// generated stylesheet URLs into the existing offline shell, and a
// digest of each file in it, so that the service worker keeps only this build.
// This runs only at build time; it adds no client or Worker dependency.
export default function offlineStyles() {
  return {name:'wikiscroll-offline-styles',hooks:{
    'astro:build:done':async({dir})=>{
      const walk=async(folder)=>{
        const entries=await readdir(folder,{withFileTypes:true});
        const files=await Promise.all(entries.map(entry=>entry.isDirectory()?walk(new URL(entry.name+'/',folder)):[new URL(entry.name,folder)]));
        return files.flat();
      };
      // The scripts share their top-level names, so esbuild leaves those alone.
      // sw.js is compiled below, and the dictionaries hold little but text.
      for(const {name} of (await readdir(dir,{withFileTypes:true})).filter(entry=>entry.isFile()&&entry.name.endsWith('.js')&&entry.name!=='sw.js')){
        const url=new URL(name,dir);
        await writeFile(url,await minifyScript(await readFile(url,'utf8')));
      }
      const pages=(await walk(dir)).filter(url=>url.pathname.endsWith('.html')).sort((a,b)=>a.href.localeCompare(b.href));
      const styles=new Set(),hash=createHash('sha256');
      for(const page of pages){
        const html=await readFile(page,'utf8');hash.update(html);
        for(const [,href] of html.matchAll(/<link\b[^>]*href="([^\"]+\.css)"[^>]*>/g))if(href.startsWith('/_astro/'))styles.add(href);
      }
      const assets=[...styles].sort();
      if(!assets.length)throw Error('Astro produced no reader stylesheet; refusing an incomplete offline shell');
      for(const href of assets)hash.update(await readFile(new URL(href.slice(1),dir)));
      const swPath=new URL('sw.js',dir),source=await readFile(swPath,'utf8');
      if(!source.includes('/* ASTRO_STYLES */'))throw Error('Offline stylesheet placeholder is missing');
      const compiled=source.replace('/* ASTRO_STYLES */',assets.map(asset=>JSON.stringify(asset)).join(','))
        .replace(/const CACHE='([^']+)';/,(_,name)=>`const CACHE='${name}-${hash.digest('hex').slice(0,12)}';`);
      const list=name=>JSON.parse(compiled.match(new RegExp(`^const ${name}=(\\[.*\\]);$`,'m'))[1].replaceAll("'",'"')),digests={};
      // The two pages have none, because the Worker adds to them. sw.js checks them itself.
      for(const url of [...list('SHELL'),...list('DICTIONARIES')])if(!url.endsWith('/'))digests[url]='sha256-'+createHash('sha256').update(await readFile(new URL(url.slice(1).split('?')[0],dir))).digest('base64');
      if(!compiled.includes('{/* SHELL_DIGESTS */}'))throw Error('Offline digest placeholder is missing');
      await writeFile(swPath,compiled.replace('{/* SHELL_DIGESTS */}',()=>JSON.stringify(digests)));
    },
  }};
}
