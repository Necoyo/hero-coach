// One street and camera. Each season supplies scenery, atmosphere and surface
// tokens via its data-season selector. Player and recommendation state is separate.
const streetSeasons = {
  base: {caption:'King’s Row · Evening', holidayLights:false},
  christmas: {caption:'King’s Row · Winter Wonderland', holidayLights:true}
};
let streetSeason='christmas';
try {
  const saved=localStorage.getItem('hero-coach-street-season');
  if(Object.hasOwn(streetSeasons,saved))streetSeason=saved;
} catch {}
let christmas=streetSeason==='christmas';

function setStreetSeason(id,remember=false){
  if(!Object.hasOwn(streetSeasons,id))return;
  streetSeason=id;
  const season=streetSeasons[id];
  christmas=id==='christmas';
  document.body.dataset.season=id;
  document.body.classList.toggle('christmas',season.holidayLights);
  byId('sceneEdition').textContent=season.caption;
  byId('streetCaption').textContent=season.caption;
  const toggle=byId('christmasToggle');
  toggle.setAttribute('aria-checked',String(christmas));
  if(remember){try{localStorage.setItem('hero-coach-street-season',id);}catch{}}
}
function applyChristmas(){setStreetSeason(christmas?'christmas':'base');}
byId('christmasToggle').onclick=()=>setStreetSeason(christmas?'base':'christmas',true);
byId('openStreet').onclick=()=>byId('streetView').showModal();
byId('closeStreet').onclick=()=>byId('streetView').close();

if(typeof window!=='undefined'&&window.matchMedia){
  const scene=document.querySelector('.street-camera');
  const media=window.matchMedia('(pointer:fine) and (prefers-reduced-motion:no-preference)');
  if(scene){
    let frame=0,x=0,y=0;
    const paint=()=>{
      frame=0;
      scene.style.setProperty('--look-x',x.toFixed(1)+'px');
      scene.style.setProperty('--look-y',y.toFixed(1)+'px');
    };
    const reset=()=>{x=0;y=0;if(!frame)frame=requestAnimationFrame(paint);};
    window.addEventListener('pointermove',event=>{
      if(!media.matches||event.pointerType==='touch')return;
      x=(.5-event.clientX/window.innerWidth)*13;
      y=(.5-event.clientY/window.innerHeight)*9;
      if(!frame)frame=requestAnimationFrame(paint);
    },{passive:true});
    document.documentElement.addEventListener('pointerleave',reset);
    media.addEventListener('change',reset);
  }
}
