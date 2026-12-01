const test = require('node:test');
const assert = require('node:assert/strict');
const {combineRates} = require('../assets/js/00-peer-profiles.js');

function sample(mode, seconds, raw, summary) {
  return {mode, seconds, raw: {game: {time_played: seconds}, ...raw}, summary};
}

test('a short observed mode cannot stand in for the whole career', () => {
  const comp = sample('competitive', 600, {average: {healing_done_avg_per_10_min: 9000}});
  const qp = sample('quickplay', 5400, {});
  const sparse = combineRates([comp, qp]);
  assert.equal(sparse.metrics.healing, undefined);
  assert.equal(sparse.modeMetrics.competitive.healing, 9000);
  const covered = combineRates([comp, {...qp, summary: {average: {healing: 6000}}}]);
  assert.equal(covered.metrics.healing, 6300);
});

test('matching rates and totals produce the same per-ten result, including zero', () => {
  const reported = sample('quickplay', 1200, {average: {hero_damage_done_avg_per_10_min: 5000, deaths_avg_per_10_min: 0}});
  const totals = sample('quickplay', 1200, {combat: {hero_damage_done: 10000, deaths: 0}});
  assert.deepEqual(combineRates([reported]).metrics, combineRates([totals]).metrics);
  const allDamage = sample('quickplay', 1200, {combat: {all_damage_done: 18000}}, {average: {damage: 9000}});
  assert.equal(combineRates([allDamage]).metrics.damage, undefined);
});

test('hero abilities keep one canonical value and their own reporting coverage', () => {
  const sampleA=sample('quickplay', 600, {hero_specific: {players_resurrected_avg_per_10_min: 2, resurrects_avg_per_10_min: 3}});
  const sampleB=sample('competitive', 600, {hero_specific: {successful_resurrections_avg_per_10_min: 0, ultimates_negated_avg_per_10_min: 1}});
  const {metrics}=combineRates([sampleA,sampleB]);
  assert.equal(metrics['utility:players_resurrected_avg_per_10_min'],1);
  assert.equal(metrics['utility:ultimates_negated_avg_per_10_min'],1);
  assert.equal(Object.keys(metrics).length,2);
});
