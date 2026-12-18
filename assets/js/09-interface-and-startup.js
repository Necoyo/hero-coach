// Hero Coach application section: 09-interface-and-startup.js
let derivedCache=null;
function memoDerived(name,fn,key){return function(...args){if(!derivedCache)return fn(...args);const id=name+':'+key(...args);if(!derivedCache.has(id))derivedCache.set(id,fn(...args));return derivedCache.get(id);};}
combinedHero=memoDerived('hero',combinedHero,k=>k);
personalMeasurements=memoDerived('measurements',personalMeasurements,k=>k);
heroMetrics=memoDerived('metrics',heroMetrics,h=>h.key);
roleHistory=memoDerived('hours',roleHistory,k=>k);
combatEvidence=memoDerived('combat',combatEvidence,k=>k);
kitAssessment=memoDerived('kit',kitAssessment,k=>k);
kitFeatures=memoDerived('features',kitFeatures,k=>k);
kitSimilarity=memoDerived('similarity',kitSimilarity,(a,b)=>a+':'+b);
candidates=memoDerived('candidates',candidates,k=>k);
recentMetricTrend=memoDerived('trend',recentMetricTrend,h=>h.key);
performanceAssessment=memoDerived('assessment',performanceAssessment,h=>h.key);
adviceEvidence=memoDerived('advice-evidence',adviceEvidence,h=>h.key);
scoreParts=memoDerived('score',scoreParts,i=>i.hero.key);
roleRanking=memoDerived('role-ranking',roleRanking,k=>k);
recommendations=memoDerived('main',recommendations,k=>k);
transferSources=memoDerived('transfer',transferSources,()=>0);
function renderTransaction(fn){return function(...args){if(derivedCache)return fn(...args);derivedCache=new Map();try{return fn(...args);}finally{derivedCache=null;}};}
render=renderTransaction(render);renderAdvice=renderTransaction(renderAdvice);renderRoster=renderTransaction(renderRoster);

// One movable explanation window. Re-rendering cards cannot move or hide this portal.
let activeExplanation=null;
function windowPosition(x,y,w,h,vw,vh){return {left:Math.max(12,Math.min(x,vw-w-12)),top:Math.max(12,Math.min(y,vh-h-12))};}
function placeExplanation(x,y){if(!activeExplanation)return;const body=activeExplanation.body;body.style.width=Math.min(activeExplanation.info.classList.contains('hero-stats-entry')?600:540,document.documentElement.clientWidth-24)+'px';const rect=body.getBoundingClientRect(),p=windowPosition(x,y,rect.width,rect.height,document.documentElement.clientWidth,window.innerHeight);body.style.left=p.left+'px';body.style.top=p.top+'px';}
function closeInfoPopover(info,returnFocus=false){
 if(activeExplanation&&(!info||activeExplanation.info===info)){const current=activeExplanation;activeExplanation=null;current.body.classList.remove('floating-explanation');current.body.style.left='';current.body.style.top='';current.info.append(current.body);current.info.open=false;if(returnFocus)(current.trigger.isConnected?current.trigger:document.getElementById(current.trigger.id))?.focus({preventScroll:true});return;}
 if(info){info.open=false;if(returnFocus)info.querySelector('summary')?.focus();}
}
function openExplanation(info,event){
 closeInfoPopover(null);const trigger=info.querySelector('summary'),body=info.querySelector('.info-content');if(!body)return;
 const title=trigger.getAttribute('aria-label')||trigger.textContent.replace(/^ⓘ /,'');
 if(!body.querySelector('.window-handle')){
  const content=node('div','','window-content');while(body.firstChild)content.append(body.firstChild);
  const handle=node('div','','window-handle');handle.tabIndex=0;handle.setAttribute('aria-label','Move explanation with arrow keys');
  handle.append(node('strong',title),node('span','Drag to move'));
  const close=node('button','×','popover-close');close.type='button';close.setAttribute('aria-label','Close explanation');handle.append(close);body.append(handle,content);
 }
 activeExplanation={info,trigger,body,drag:null};info.open=true;body.classList.add('floating-explanation');body.setAttribute('role','dialog');body.setAttribute('aria-label',title);document.body.append(body);
 const r=trigger.getBoundingClientRect();placeExplanation(event?.detail?event.clientX+16:r.left,event?.detail?event.clientY+16:r.bottom+8);
 if(!event?.detail)body.querySelector('.popover-close')?.focus({preventScroll:true});
}
document.addEventListener('click',event=>{
 const target=event.target,close=target.closest?.('.popover-close');
 if(close){event.preventDefault();closeInfoPopover(null,true);return;}
 if(activeExplanation?.body.contains(target))return;
 const summary=target.closest?.('.info-popover>summary');
 if(summary){event.preventDefault();const info=summary.parentElement;if(activeExplanation?.info===info)closeInfoPopover(info,true);else openExplanation(info,event);return;}
 const pick=target.closest?.('#recommendations .pick');
 if(pick&&!target.closest('button,a,input,select,details')&&!window.getSelection()?.toString()){
   const info=pick.querySelector('.hero-stats-entry');
   if(info){if(activeExplanation?.info===info)closeInfoPopover(info,true);else openExplanation(info,event);return;}
 }
 closeInfoPopover(null);
});
document.addEventListener('pointerdown',event=>{
 const handle=event.target.closest?.('.window-handle');if(!handle||event.target.closest('button')||!activeExplanation||event.button!==0)return;
 event.preventDefault();const r=activeExplanation.body.getBoundingClientRect();activeExplanation.drag={x:event.clientX,y:event.clientY,left:r.left,top:r.top};handle.setPointerCapture(event.pointerId);
});
document.addEventListener('pointermove',event=>{const d=activeExplanation?.drag;if(d)placeExplanation(d.left+event.clientX-d.x,d.top+event.clientY-d.y);});
document.addEventListener('pointerup',()=>{if(activeExplanation)activeExplanation.drag=null;});
document.addEventListener('pointercancel',()=>{if(activeExplanation)activeExplanation.drag=null;});
document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&activeExplanation){event.preventDefault();closeInfoPopover(null,true);return;}
 if(event.target.matches?.('.window-handle')&&activeExplanation&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)){event.preventDefault();const r=activeExplanation.body.getBoundingClientRect();placeExplanation(r.left+({ArrowLeft:-20,ArrowRight:20}[event.key]||0),r.top+({ArrowUp:-20,ArrowDown:20}[event.key]||0));}
});
if(typeof window!=='undefined')window.addEventListener('resize',()=>{if(activeExplanation){const r=activeExplanation.body.getBoundingClientRect();placeExplanation(r.left,r.top);}});

for (const button of document.querySelectorAll("[data-pick-role]")) {
  button.addEventListener("click", () => {
    byId("recommendations").dataset.visibleRole = button.dataset.pickRole;
    for (const choice of document.querySelectorAll("[data-pick-role]")) {
      choice.setAttribute("aria-pressed", String(choice === button));
    }
  });
}
for(const link of document.querySelectorAll('header a[href="#connectionPanel"]'))link.addEventListener('click', () => {
  byId('connectionPanel').open = true;
});

try{
 restore();
 restoreAfterSiteUpdate();
 if (globalThis.overwatchNav?.connect()) {
   document.querySelector('[data-pick-role="'+selectedRole+'"]')?.click();
 }
 setStreetSeason(streetSeason);
 // Keep the last selected friend account when reopening this browser.
 byId("battletag").value = displayTag().split("#")[0]; byId("tagNumber").value = displayTag().split("#")[1];
 byId("platform").value = account.platform;
 byId("region").value = account.region;
 render();
}catch(error){notice("Dashboard setup failed: "+errorText(error),true);}
// Keep refresh outside the render guard: a rendering problem must not leave the
// page forever on its initial “connecting” message or prevent data recovery.
void refresh();

