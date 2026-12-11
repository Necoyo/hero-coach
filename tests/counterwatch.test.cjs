const test = require('node:test');
const assert = require('node:assert/strict');
const { readTable } = require('../scripts/collect-counterwatch.cjs');

test('the public benchmark collector rejects unverified rank and preserves actual zero', () => {
  const row = {
    href: '/stats/overwatch/heroes/soldier76?type=Ranked&division=Diamond',
    cells: ['Soldier: 76','16','5','3','12,345','0','—','1,000']
  };
  const raw = {
    updated: new Date().toLocaleDateString('en-US', {month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}),
    columns: ['Hero','Kills','Deaths','Assists','Damage','Healing','Mitigation','Sample'],
    rows: [row]
  };
  const collected = readTable(raw,'Diamond').heroes['soldier-76'];
  assert.equal(collected.matches,1000);
  assert.equal(collected.stats.damage,12345);
  assert.equal(collected.stats.healing,0);
  assert.equal(collected.stats.mitigation,undefined);
  assert.throws(() => readTable(raw,'Gold'),/did not confirm/);
  assert.throws(() => readTable({...raw,updated:'Jan 1, 2000'},'Diamond'),/recent benchmark date/);
});
