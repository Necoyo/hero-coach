const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname,'../assets/js/08-world.js'),'utf8');

function openWorld(saved, denied=false){
  const nodes=new Map();
  const byId=id=>{
    if(!nodes.has(id))nodes.set(id,{setAttribute(key,value){this[key]=value;}});
    return nodes.get(id);
  };
  const body={dataset:{},classList:{toggle(){}}};
  const context=vm.createContext({document:{body},byId,localStorage:{
    getItem(){if(denied)throw Error('Storage disabled');return saved;},
    setItem(key,value){if(denied)throw Error('Storage disabled');saved=value;}
  }});
  vm.runInContext(source+'\nsetStreetSeason(streetSeason);',context);
  return {body,byId,context,saved:()=>saved};
}
test('Christmas is the initial dressing and the switch restores the base street',()=>{
  const world=openWorld(null),toggle=world.byId('christmasToggle');
  assert.equal(world.body.dataset.season,'christmas');
  toggle.onclick();
  assert.equal(world.body.dataset.season,'base');
  assert.equal(toggle['aria-checked'],'false');
  assert.equal(world.byId('sceneEdition').textContent,'King’s Row · Evening');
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
