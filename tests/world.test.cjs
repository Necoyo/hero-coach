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
    if(!nodes.has(id))nodes.set(id,{setAttribute(key,value){this[key]=value;}});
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
  assert.equal(world.byId('sceneEdition').textContent,'Hero selection');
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
