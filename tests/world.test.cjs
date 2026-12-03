const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname,'../assets/js/08-world.js'),'utf8');

function openWorld(saved, denied=false){
  const nodes=new Map();
  const store=new Map(Object.entries(saved && typeof saved==="object"?saved:{"hero-coach-street-season":saved}));
  const byId=id=>{
    if(!nodes.has(id))nodes.set(id,{setAttribute(key,value){this[key]=value;},getAttribute(key){return this[key];}});
    return nodes.get(id);
  };
  const body={dataset:{},classList:{toggle(){}}};
  const context=vm.createContext({document:{body},byId,localStorage:{
    getItem(key){if(denied)throw Error('Storage disabled');return store.get(key)??null;},
    setItem(key,value){if(denied)throw Error('Storage disabled');store.set(key,value);}
  }});
  vm.runInContext(source+'\nsetStreetSeason(streetSeason);',context);
  return {body,byId,context,saved:()=>Object.fromEntries(store)};
}
test('Christmas is the initial dressing and the switch restores the base street',()=>{
  const world=openWorld(null),toggle=world.byId('christmasToggle');
  assert.equal(world.body.dataset.season,'christmas');
  toggle.onclick();
  assert.equal(world.body.dataset.season,'base');
  assert.equal(toggle['aria-checked'],'false');
  assert.equal(world.byId('streetCaption').textContent,'Hero selection');
  assert.equal(openWorld(world.saved()).body.dataset.season,'base');
  toggle.onclick();
  assert.equal(toggle['aria-checked'],'true');
});
test('unknown stored seasons and blocked storage leave the environment usable',()=>{
  assert.equal(openWorld('unknown').body.dataset.season,'christmas');
  const world=openWorld(null,true);
  world.byId('christmasToggle').onclick();
  assert.equal(world.body.dataset.season,'base');
});

test('the inn door toggles, resets with the scenery, and stays interactive in wallpaper view',()=>{
  const world=openWorld(null),door=world.byId('innDoor'),scene=world.byId('streetWorld');
  const dialog=world.byId('streetView');
  let parent=world.body;
  dialog.prepend=el=>{assert.equal(el,scene);parent=dialog;};
  world.body.prepend=el=>{assert.equal(el,scene);parent=world.body;};
  dialog.showModal=()=>{dialog.open=true;};
  dialog.close=()=>{dialog.open=false;dialog.onclose();};
  world.byId('wallpaperStreet').onclick();
  world.byId('openStreet').onclick();
  assert.equal(parent,dialog);assert.equal(door.tabIndex,0);
  door.onclick();assert.equal(door['aria-pressed'],'true');
  door.onclick();assert.equal(door['aria-pressed'],'false');
  door.onclick();
  world.byId('closeStreet').onclick();
  assert.equal(parent,world.body);assert.equal(door.tabIndex,-1);
  world.byId('christmasToggle').onclick();
  assert.equal(door['aria-pressed'],'false');
});

test('wallpaper and Christmas are independent across all four combinations and reloads',()=>{
  let world=openWorld(null);
  assert.equal(world.body.dataset.wallpaper,'original');
  for(const [style,button] of [['street','wallpaperStreet'],['original','wallpaperOriginal']]){
    world.byId(button).onclick();
    for(const season of ['base','christmas']){
      world.byId('christmasToggle').onclick();
      assert.equal(world.body.dataset.wallpaper,style);
      assert.equal(world.body.dataset.season,season);
      world=openWorld(world.saved());
      assert.equal(world.body.dataset.wallpaper,style);
      assert.equal(world.body.dataset.season,season);
      assert.equal(world.byId(button)['aria-pressed'],'true');
    }
  }
});

test('every scene has its own reversible landmark, synchronized with its wallpaper control',()=>{
  const world=openWorld(null,true);
  const hotspot=world.byId('sceneLandmark'),shortcut=world.byId('landmarkShortcut');
  const door=world.byId('innDoor'),names=new Set();
  for(const style of ['wallpaperOriginal','wallpaperStreet']){
    world.byId(style).onclick();
    for(let i=0;i<2;i++){
      world.byId('christmasToggle').onclick();
      assert.equal(shortcut['aria-pressed'],'false');
      assert.equal(hotspot['aria-label'],shortcut.textContent);
      assert.ok(world.byId('streetHint').textContent);
      names.add(shortcut.textContent);
      hotspot.onclick();
      assert.equal(world.body.dataset.landmark,'lit');
      assert.equal(shortcut['aria-pressed'],'true');
      shortcut.onclick();
      assert.equal(world.body.dataset.landmark,'idle');
      assert.equal(hotspot['aria-pressed'],'false');
      shortcut.onclick();
      assert.equal(door['aria-pressed'],'false');
    }
  }
  assert.equal(names.size,4);
});

test('clock works from the dashboard in both seasons, independently of the tree and inn',()=>{
  const world=openWorld(null),clock=world.byId('dashboardClock'),face=world.byId('winterClock');
  const tree=world.byId('sceneLandmark'),door=world.byId('innDoor');
  assert.equal(clock.hidden,true);
  world.byId('wallpaperStreet').onclick();
  assert.equal(clock.hidden,false);assert.equal(face.hidden,false);
  clock.onclick();tree.onclick();door.onclick();
  face.onclick();
  assert.equal(clock['aria-pressed'],'false');
  assert.equal(tree['aria-pressed'],'true');
  assert.equal(door['aria-pressed'],'true');
  world.byId('christmasToggle').onclick();
  assert.equal(face.hidden,true);assert.equal(clock.hidden,false);
  clock.onclick();assert.equal(tree['aria-pressed'],'true');
  tree.onclick();assert.equal(clock['aria-pressed'],'false');
  assert.equal(world.body.dataset.nightfall,'dusk');
});
