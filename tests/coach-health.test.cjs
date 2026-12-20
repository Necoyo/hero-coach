const test=require('node:test');
const assert=require('node:assert/strict');
const {coachHealth}=require('../assets/js/coach-health.js');

const now=Date.now();
const stats={source:'OverFast',at:now,stats:{general:{games_played:52}}};
const detail={source:'OverFast',at:now,stats:{hero:{game:{}}}};
const data={competitive:stats,quickplay:stats};
const defaults={now,player:'Player',modes:{competitive:'Competitive',quickplay:'Quick Play'},
 data,career:{competitive:detail,quickplay:detail},errors:{},careerErrors:{},peers:'ok',globalStats:'ok'};
const check=changes=>coachHealth({...defaults,...changes});

test('Coach status distinguishes an empty visit, pending checks and a fully loaded profile',()=>{
 assert.equal(check({player:''}).state,'idle');
 for(const pending of [{busy:true},{peers:'pending'},{globalStats:'pending'}])assert.equal(check(pending).state,'pending');
 const current=check();
 assert.equal(current.state,'ok');
 assert.deepEqual(current.rows.map(r=>r.text),['52 games','52 games','Available','Available','Available']);
});

test('failed refresh keeps previous counts visibly distinct from a current profile',()=>{
 const errors={competitive:'Offline',quickplay:'Offline'};
 assert.equal(check({data:{},errors}).state,'error');
 const failed=check({errors});
 assert.equal(failed.state,'error');
 assert.match(failed.rows[0].text,/52 games · Previous data/);
 assert.equal(check({errors:{competitive:'Failed'}}).state,'limited');
 assert.equal(check().state,'ok');
});

test('missing modes, stale data and snapshots never report a fully current profile',()=>{
 for(const item of [{...stats,at:null},{...stats,at:now-50*3600000},{...stats,source:'Local file'},
   {...stats,stats:{general:{games_played:0}}},undefined]){
  assert.equal(check({data:{competitive:item,quickplay:stats}}).state,'limited');
 }
});

test('Coach reports incomplete comparisons, hero details and global stats independently',()=>{
 for(const change of [{profileError:true},{globalStats:'limited'},{peers:'missing'},
   {careerErrors:{quickplay:'Failed'}},{career:{}},{career:{competitive:detail,quickplay:{...detail,source:'OWAPI.EU'}}}]){
  assert.equal(check(change).state,'limited');
 }
 assert.equal(check({career:{}}).rows[2].text,'Unavailable');
 assert.equal(check({peers:'missing'}).rows[3].text,'Unavailable');
 assert.equal(check({globalStats:'limited'}).rows[4].text,'Partial');
});
