const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../assets/tool-nav.js'),'utf8');
const origin='https://necoyo.github.io';
const coach='/hero-coach/',maps='/hero-coach/map-picks/',tester='/hero-coach/OW2-Tracking-Tester.html';
function page(pathname,hash='',referrer=''){
  const listeners={};
  let assigned,cleaned;
  const state={
    window:{},URL,account:{player:'Sample-1111',platform:'pc',region:'europe'},
    data:{},busy:false,selectedRole:'support',personal:false,profileProvider:'auto',
    setAccount(next){state.account=next;state.data={};},
    history:{replaceState(_,title,url){cleaned=url;}},
    location:{origin,pathname,search:'',hash,assign(url){assigned=new URL(url);}},
    document:{referrer,addEventListener(type,fn){listeners[type]=fn;}}
  };
  vm.runInNewContext(source,state);
  return {state,nav:state.window.overwatchNav,cleaned,follow(href,quick=false){
    assigned=undefined;
    listeners.click({button:0,target:{closest:()=>({href: new URL(href,origin).href,hasAttribute:k=>quick&&k==='data-quick-map'})},preventDefault(){}});
    return assigned;
  }};
}
test('a chosen profile follows same-site tool links with no storage or stats in the transfer',()=>{
  const first=page(coach);
  assert.equal(first.nav.connect(),false);
  first.state.data={competitive:{privateMarker:true}};
  assert.equal(first.follow(maps),undefined);
  first.nav.choose();
  const account={player:'Pílót-12345',platform:'console',region:'asia'};
  Object.assign(first.state,{account,personal:true,profileProvider:'overfast',selectedRole:'tank'});
  let url=first.follow(tester);
  assert.equal(url.search,'');
  assert.ok(!url.href.includes('privateMarker'));
  for(const path of ['/',maps]){
    const via=page(url.pathname,url.hash);
    assert.equal(via.cleaned,url.pathname);
    url=via.follow(path);
  }
  const last=page(maps,url.hash);
  assert.equal(last.nav.connect(),true);
  assert.deepEqual({...last.state.account},account);
  assert.equal(last.state.profileProvider,'overfast');
  assert.equal(last.state.personal,true);
  assert.equal(last.state.selectedRole,'tank');
  assert.equal(last.follow(coach),undefined);
  last.state.data={quickplay:{}};
  last.state.account.player='Changed-1357';
  assert.match(last.follow(coach).hash,/Changed-1357/);
  assert.equal(last.follow('https://example.org/'),undefined);
  assert.equal(last.follow('/hero-coach/other/'),undefined);
  assert.equal(last.follow(maps+'#mode=escort'),undefined);
});
test('malformed fragments are cleared and normal map setups stay untouched',()=>{
  for(const hash of ['#ow-profile=%','#ow-profile=null','#ow-profile='+encodeURIComponent(JSON.stringify({
    player:'../name-123',platform:'pc',region:'europe',provider:'auto',role:'tank',lessAim:false
  }))]){
    const p=page(maps,hash);
    assert.equal(p.cleaned,maps);
    assert.equal(p.nav.connect(),false);
  }
  assert.equal(page(maps,'#map=dorado&side=attack').cleaned,undefined);
});
test('quick map links retain the public selection and strip the temporary profile on arrival',()=>{
  const start=page(coach);
  start.nav.connect();
  start.nav.choose();
  start.state.data={competitive:{}};
  start.state.selectedRole='tank';
  start.state.personal=true;
  const home=page('/',start.follow('/').hash);
  assert.equal(home.nav.preferredRole,'tank');
  const setup='#map=kings-row&role=damage&side=defense';
  assert.equal(home.follow(maps+setup),undefined);
  const target=home.follow(maps+setup,true);
  const picks=page(maps,target.hash);
  assert.equal(picks.cleaned,maps+setup);
  assert.equal(picks.nav.connect(),true);
  assert.equal(picks.state.personal,true);
  assert.equal(home.follow(maps+setup+'&extra=1',true),undefined);
  assert.equal(home.follow(tester+setup,true),undefined);
  assert.equal(page('/').follow(maps+setup,true),undefined);
});
