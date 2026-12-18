// Load the exact browser modules in their published order. No account data is
// written to the site by the refresh or audit scripts.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const crypto=require('node:crypto');
const root=path.join(__dirname,'../map-picks');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const digest=text=>crypto.createHash('sha256').update(text).digest('hex').slice(0,12);
function engine(extra={}){
  const ctx=vm.createContext({localStorage:{getItem:()=>null,setItem:()=>{}},
    URLSearchParams,URL,AbortController,AbortSignal,setTimeout,clearTimeout,console,...extra});
  const run=code=>vm.runInContext(code,ctx);
  for(const [,name] of read('index.html').matchAll(/<script defer src="([^"?]+)/g)){
    if(name!=='page.js')vm.runInContext(read(name),ctx,{filename:name});
  }
  return run;
}
function versionAssets(){
  const html=read('index.html').replace(/(src|href)="([a-z0-9-]+\.(?:js|css))(?:\?v=\w+)?"/g,
    (_,attr,file)=>attr+'="'+file+'?v='+digest(read(file))+'"');
  fs.writeFileSync(path.join(root,'index.html'),html);
}
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let next=0,queue=Promise.resolve();
async function request(url,options={}){
  const host=new URL(url).hostname;
  if(host==='overfast-api.tekrop.fr'){
    const turn=queue.then(async()=>{await wait(Math.max(0,next-Date.now()));next=Date.now()+1120;});
    queue=turn;
    await turn;
  }
  const response=await fetch(url,{...options,signal:options.signal||AbortSignal.timeout(24000)});
  if(response.status===429)next=Math.max(next,Date.now()+1000*(Number(response.headers.get('retry-after'))||30));
  return response;
}
async function download(url,json=true){
  for(let i=0;;i++){
    try{
      const response=await request(url);
      if(!response.ok)throw Error('HTTP '+response.status+' from '+new URL(url).hostname);
      return json?await response.json():await response.text();
    }catch(error){
      if(i===2||/HTTP 4(?!29)/.test(error.message))throw error;
      await wait(2500*(i+1));
    }
  }
}
module.exports={root,read,engine,versionAssets,digest,download,request,wait};
