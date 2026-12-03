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
const wallpaperDialog=byId('streetView');
byId('openStreet').onclick=()=>{
  wallpaperDialog.prepend(byId('streetWorld'));
  byId('innDoor').tabIndex=0;
  wallpaperDialog.showModal();
};
byId('closeStreet').onclick=()=>wallpaperDialog.close();
wallpaperDialog.onclose=()=>{
  document.body.prepend(byId('streetWorld'));
  byId('innDoor').tabIndex=-1;
};


function setWallpaper(id,remember=false){
  if(!Object.hasOwn(wallpapers,id))return;
  setInnDoor(false);
  wallpaper=id;
  document.body.dataset.wallpaper=id;
  const caption=wallpapers[id][streetSeason]||streetSeasons[streetSeason].caption;
  byId('streetCaption').textContent=caption;
  byId('wallpaperOriginal').setAttribute('aria-pressed',String(id==='original'));
  byId('wallpaperStreet').setAttribute('aria-pressed',String(id==='street'));
  if(remember){try{localStorage.setItem('hero-coach-wallpaper',id);}catch{}}
}
byId('wallpaperOriginal').onclick=()=>setWallpaper('original',true);
byId('wallpaperStreet').onclick=()=>setWallpaper('street',true);
