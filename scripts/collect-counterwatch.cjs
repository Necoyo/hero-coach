'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { heroes } = require('../assets/js/00-peer-profiles.js');

const provider = 'https://www.counterwatch.gg/stats/overwatch/tier-list';
const divisions = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Emerald', 'Diamond', 'Master', 'Grandmaster+'];
const fields = { Kills: 'elims', Deaths: 'deaths', Assists: 'assists', Damage: 'damage', Healing: 'healing', Mitigation: 'mitigation' };
const slugKey = slug => slug.replaceAll('-', '');
const heroKeys = new Map(heroes.map(hero => [slugKey(hero.key), hero.key]));
const number = text => typeof text === 'string' && /^\d[\d,]*(?:\.\d+)?$/.test(text.trim())
  ? Number(text.trim().replaceAll(',', '')) : null;

function readTable({ columns, rows, updated }, division) {
  const date = Date.parse(updated + ' UTC');
  if (!Number.isFinite(date) || date > Date.now() || Date.now() - date > 4 * 86400000) {
    throw new Error('Counterwatch did not show a recent benchmark date for ' + division);
  }
  if (!columns.includes('Sample') || Object.keys(fields).some(field => !columns.includes(field))) {
    throw new Error('Counterwatch benchmark headers changed for ' + division);
  }
  const entries = {};
  for (const { href, cells } of rows) {
    const url = new URL(href, provider);
    if (url.origin !== new URL(provider).origin || url.searchParams.get('type') !== 'Ranked'
      || url.searchParams.get('division') !== division || (url.searchParams.get('mode') || '5V5') !== '5V5') {
      throw new Error('Counterwatch row did not confirm the requested 5v5 Ranked division ' + division);
    }
    const slug = url.pathname.match(/^\/stats\/overwatch\/heroes\/([a-z0-9-]+)$/)?.[1];
    if (!slug) throw new Error('Unrecognized Counterwatch hero link');
    const key = heroKeys.get(slugKey(slug)) || slug;
    const matches = number(cells[columns.indexOf('Sample')]);
    if (!Number.isSafeInteger(matches) || matches <= 0) continue;
    const stats = {};
    for (const [label, field] of Object.entries(fields)) {
      const value = number(cells[columns.indexOf(label)]);
      if (value !== null && value >= 0 && value <= 100000) stats[field] = value;
    }
    if (Object.hasOwn(entries, key)) throw new Error('Duplicate Counterwatch row for ' + key);
    if (Object.keys(stats).length > 0) entries[key] = { matches, stats };
  }
  return { date, heroes: entries };
}

async function collectDivision(page, division) {
  const url = new URL(provider);
  url.search = new URLSearchParams({ type: 'Ranked', division, view: 'stats' });
  const response = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 25000 });
  if (!response?.ok()) throw new Error('Counterwatch returned HTTP ' + response?.status());

  const table = page.getByRole('table').filter({ has: page.getByRole('columnheader', { name: 'Mitigation' }) });
  await table.getByRole('link').first().waitFor({ state: 'visible', timeout: 25000 });
  const { columns, rows } = await table.evaluate(element => ({
    columns: [...element.querySelectorAll('thead th')].map(cell => cell.querySelector('button')?.innerText.match(/^\S+/)?.[0] || cell.innerText.trim()),
    rows: [...element.querySelectorAll('tbody tr')].map(row => ({
      href: row.cells[0]?.querySelector('a')?.href,
      cells: [...row.cells].map(cell => {
        const roleAverage = cell.querySelector('[title="Role average"]');
        return (roleAverage?.previousElementSibling || cell.querySelector('span'))?.textContent?.trim() ?? '';
      })
    }))
  }));
  const updated = (await page.locator('main').innerText()).match(/Updated\s+([A-Z][a-z]+ \d{1,2}, \d{4})\./)?.[1];
  return readTable({ columns, rows, updated }, division);
}

async function main() {
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.COUNTERWATCH_CHROME || undefined, channel: process.env.COUNTERWATCH_CHROME ? undefined : 'chrome' });
  const result = { version: 1, queue: '5v5-ranked', at: Date.now(), divisions: {} };
  try {
    const page = await browser.newPage();
    await page.route('**/*', route =>
      ['image', 'font', 'media'].includes(route.request().resourceType()) ? route.abort() : route.continue()
    );
    for (const division of divisions) {
      try {
        const stats = await collectDivision(page, division);
        result.divisions[division.toLowerCase()] = stats;
        console.log(division + ': ' + Object.keys(stats.heroes).length + ' benchmarked heroes');
      } catch (error) {
        console.warn(division + ': ' + error.message);
      }
    }
  } finally {
    await browser.close();
  }
  const count = Object.values(result.divisions).reduce((sum, group) => sum + Object.keys(group.heroes).length, 0);
  if (!count) throw new Error('Counterwatch returned no verified ranked hero benchmarks');
  const output = 'references/counterwatch.json';
  // Keep the last good division if the provider had a transient outage.
  const existing = await fs.readFile(output, 'utf8').then(JSON.parse).catch(() => null);
  for (const [key, group] of Object.entries(existing?.divisions || {})) {
    if (!Object.keys(result.divisions[key]?.heroes || {}).length && Date.now() - group.date <= 4 * 86400000) result.divisions[key] = group;
  }
  await fs.mkdir(path.dirname(output), { recursive: true });
  await fs.writeFile(output, JSON.stringify(result) + '\n');
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { readTable };
