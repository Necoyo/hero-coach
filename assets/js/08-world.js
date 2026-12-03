// One street and camera. Each season supplies scenery, atmosphere and surface
// tokens via its data-season selector. Player and recommendation state is separate.
const streetSeasons = {
  base: {caption:'King’s Row · Evening', holidayLights:false},
  christmas: {caption:'King’s Row · Winter Wonderland', holidayLights:true}
};
const wallpapers={
  original:{base:'Hero selection',christmas:'Winter Wonderland'},
  street:{base:'King’s Row · Evening',christmas:'King’s Row · Winter Wonderland'}
};
const landmarks={
  original:{
    base:{name:'Tower searchlights',hint:'Touch the tall spire to sweep the bay with light.'},
    christmas:{name:'Northern lights',hint:'Touch the aurora to light up the sky and the ice.'}
  },
  street:{
    base:{name:'Nightfall in King’s Row',hint:'Touch the clock tower to turn dusk into night. The inn door opens, too.'},
    christmas:{name:'Christmas tree lights',hint:'Light the tree, touch the clock for nightfall, or open the inn door.'}
  }
};
let wallpaper='original';
let streetSeason='christmas';
try {
  const savedStyle=localStorage.getItem('hero-coach-wallpaper');
  if(Object.hasOwn(wallpapers,savedStyle))wallpaper=savedStyle;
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
  setWallpaper(wallpaper);
  const toggle=byId('christmasToggle');
  toggle.setAttribute('aria-checked',String(christmas));
  if(remember){try{localStorage.setItem('hero-coach-street-season',id);}catch{}}
}
function applyChristmas(){setStreetSeason(christmas?'christmas':'base');}
byId('christmasToggle').onclick=()=>setStreetSeason(christmas?'base':'christmas',true);
function setInnDoor(open){
  const door=byId('innDoor');
  door.setAttribute('aria-pressed',String(open));
  door.title=open?'Close the inn door':'Open the inn door';
}
byId('innDoor').onclick=()=>setInnDoor(byId('innDoor').getAttribute('aria-pressed')!=='true');
function setLandmark(active){
  document.body.dataset.landmark=active?'lit':'idle';
  for(const id of ['sceneLandmark','landmarkShortcut']){
    byId(id).setAttribute('aria-pressed',String(active));
  }
}
function setNightfall(active){
  document.body.dataset.nightfall=active?'night':'dusk';
  for(const id of ['dashboardClock','winterClock'])byId(id).setAttribute('aria-pressed',String(active));
  if(wallpaper==='street' && streetSeason==='base')setLandmark(active);
}
function toggleNightfall(){setNightfall(document.body.dataset.nightfall!=='night');}
function toggleLandmark(){
  if(wallpaper==='street' && streetSeason==='base')toggleNightfall();
  else setLandmark(document.body.dataset.landmark!=='lit');
}
byId('dashboardClock').onclick=toggleNightfall;
byId('winterClock').onclick=toggleNightfall;
byId('sceneLandmark').onclick=toggleLandmark;
byId('landmarkShortcut').onclick=toggleLandmark;
const wallpaperDialog=byId('streetView');
byId('openStreet').onclick=()=>{
  wallpaperDialog.prepend(byId('streetWorld'));
  byId('innDoor').tabIndex=wallpaper==='street'?0:-1;
  byId('sceneLandmark').tabIndex=0;
  byId('winterClock').tabIndex=byId('winterClock').hidden?-1:0;
  wallpaperDialog.showModal();
};
byId('closeStreet').onclick=()=>wallpaperDialog.close();
wallpaperDialog.onclose=()=>{
  document.body.prepend(byId('streetWorld'));
  byId('innDoor').tabIndex=-1;
  byId('sceneLandmark').tabIndex=-1;
  byId('winterClock').tabIndex=-1;
};


function setWallpaper(id,remember=false){
  if(!Object.hasOwn(wallpapers,id))return;
  setInnDoor(false);
  setLandmark(false);
  wallpaper=id;
  document.body.dataset.wallpaper=id;
  setNightfall(false);
  byId('dashboardClock').hidden=id!=='street';
  byId('winterClock').hidden=id!=='street' || streetSeason!=='christmas';
  const caption=wallpapers[id][streetSeason]||streetSeasons[streetSeason].caption;
  byId('streetCaption').textContent=caption;
  const landmark=landmarks[id][streetSeason];
  byId('sceneLandmark').setAttribute('aria-label',landmark.name);
  byId('sceneLandmark').title=landmark.name;
  byId('streetHint').textContent=landmark.hint;
  byId('landmarkShortcut').textContent=landmark.name;
  byId('wallpaperOriginal').setAttribute('aria-pressed',String(id==='original'));
  byId('wallpaperStreet').setAttribute('aria-pressed',String(id==='street'));
  if(remember){try{localStorage.setItem('hero-coach-wallpaper',id);}catch{}}
}
byId('wallpaperOriginal').onclick=()=>setWallpaper('original',true);
byId('wallpaperStreet').onclick=()=>setWallpaper('street',true);
