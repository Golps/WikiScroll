const fs=require('node:fs'),assert=require('node:assert/strict');
const updates=JSON.parse(fs.readFileSync(__dirname+'/prototype.json','utf8'));
for(const [name,edits] of Object.entries(updates)){
 assert.ok(['public/app.js','src/components/ReaderScripts.astro','public/sw.js','test/navigation.test.js'].includes(name));
 let source=fs.readFileSync(name,'utf8');
 for(const [old,value] of edits){assert.equal(source.split(old).length,2);source=source.replace(old,()=>value)}
 fs.writeFileSync(name,source);
}