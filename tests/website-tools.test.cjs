const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createLoader } = require('./workout-test-utils.cjs');

const site = path.join(__dirname, '..', 'website', 'src', 'data', 'tools');
const load = createLoader();
const score = load('website/src/data/tools/score.ts');

test('times parse as mm:ss and reject nonsense', () => {
  assert.equal(score.parseTime('18:30'), 1110);
  assert.equal(score.parseTime('1:02:05'), 3725);
  assert.equal(score.parseTime('45'), 45);
  assert.equal(score.parseTime('18:75'), null);
  assert.equal(score.parseTime('abc'), null);
  assert.equal(score.formatTime(1110), '18:30');
});

test('points pick the best row reached, for reps and for times', () => {
  const reps = { id: 'r', name: 'R', unit: 'reps', better: 'higher', brackets: [{ sex: 'any', ageMin: 17, ageMax: 99, points: [[3, 40], [10, 70], [20, 100]] }] };
  assert.equal(score.pointsFor(reps, 'male', 25, 2), 0);
  assert.equal(score.pointsFor(reps, 'male', 25, 12), 70);
  assert.equal(score.pointsFor(reps, 'female', 40, 25), 100);
  const run = { id: 't', name: 'T', unit: 'seconds', better: 'lower', brackets: [{ sex: 'male', ageMin: 17, ageMax: 20, points: [[1080, 100], [1500, 60], [1680, 40]] }] };
  assert.equal(score.pointsFor(run, 'male', 18, 1070), 100);
  assert.equal(score.pointsFor(run, 'male', 18, 1600), 40);
  assert.equal(score.pointsFor(run, 'male', 18, 1800), 0);
  assert.equal(score.pointsFor(run, 'female', 18, 1000), 0, 'no bracket for that sex scores nothing');
  assert.equal(score.maxPerformance(run, 'male', 18), 1080);
});

test('the DoD tape formulas compute the published equations', () => {
  // One-site (DoDI 1308.03, 2022): male 180 lb, 36 in abdomen → -26.97 - 21.6 + 71.64 = 23.07 → 23
  assert.equal(score.bodyFatPercent('dod-one-site', 'male', { heightIn: 70, weightLb: 180, abdomenIn: 36 }), 23);
  // female 140 lb, 32 in → -9.15 - 2.1 + 40.64 = 29.39 → 29
  assert.equal(score.bodyFatPercent('dod-one-site', 'female', { heightIn: 65, weightLb: 140, abdomenIn: 32 }), 29);
  assert.equal(score.waistToHeight(34, 70), 0.49);
});

const files = (dir) => (fs.existsSync(path.join(site, dir)) ? fs.readdirSync(path.join(site, dir)).filter((f) => f.endsWith('.ts')) : []);

test('every fitness chart is well formed', () => {
  for (const file of files('fitness')) {
    const mod = load(`website/src/data/tools/fitness/${file}`);
    for (const value of Object.values(mod)) {
      if (!value || typeof value !== 'object' || !('slots' in value)) continue;
      const t = value;
      assert.ok(t.provenance.sources.length > 0, `${file} ${t.id} lists an official source`);
      for (const s of t.provenance.sources) assert.match(s.url, /^https:\/\//, `${file} source is https`);
      for (const slot of t.slots) for (const ev of slot.options) {
        assert.ok(ev.brackets.length > 0, `${file} ${t.id} ${ev.id} has brackets`);
        for (const b of ev.brackets) {
          assert.ok(b.points.length > 0, `${file} ${ev.id} ${b.sex} ${b.ageMin} has rows`);
          for (const [perf, pts] of b.points) {
            assert.ok(Number.isFinite(perf) && perf >= 0, `${file} ${ev.id} performance is a number`);
            assert.ok(Number.isFinite(pts) && pts >= 0 && pts <= t.maxPoints, `${file} ${ev.id} points within the test maximum`);
          }
          // Better results never earn fewer points.
          const sorted = [...b.points].sort((x, y) => (ev.better === 'higher' ? x[0] - y[0] : y[0] - x[0]));
          for (let i = 1; i < sorted.length; i += 1) {
            assert.ok(sorted[i][1] >= sorted[i - 1][1], `${file} ${ev.id} ${b.sex} ${b.ageMin}-${b.ageMax}: points never drop as results improve (${sorted[i - 1]} → ${sorted[i]})`);
          }
        }
        // Every age group on the chart is covered for every sex the chart uses.
        for (const g of t.ageGroups) for (const sex of t.bySex ? ['male', 'female'] : ['male']) {
          assert.ok(score.bracketFor(ev, sex, g.ageMin), `${file} ${ev.id} covers ${sex} ${g.label}`);
        }
      }
    }
  }
});

test('every calculator page has search-length title and description', () => {
  const { tools } = load('website/src/data/tools/registry.ts');
  const seen = new Set();
  for (const t of tools) {
    assert.ok(t.metaTitle.length <= 60, `${t.branch}/${t.slug} title ${t.metaTitle.length} chars`);
    assert.ok(t.description.length <= 155, `${t.branch}/${t.slug} description ${t.description.length} chars`);
    assert.ok(!seen.has(`${t.branch}/${t.slug}`), 'unique path');
    seen.add(`${t.branch}/${t.slug}`);
    assert.doesNotMatch(`${t.description} ${t.lede}`, /official score|guarantee/i);
  }
});

test('Army waist-to-height follows AD 2026-13: three decimals cut off, strictly below 0.55', () => {
  const rule = { decimals: 3, truncate: true, strictlyBelow: true };
  const army = { waistToHeightMax: 0.55, waistToHeightRule: rule };
  // 38.5 / 70 = 0.55 exactly: does not meet "below 0.55".
  assert.equal(score.waistToHeight(38.5, 70, rule), 0.55);
  assert.equal(score.meetsRatio(0.55, army), false);
  // 0.5499 is cut to 0.549, not rounded up to 0.55, so it passes.
  assert.equal(score.waistToHeight(0.5499 * 1000, 1000, rule), 0.549);
  assert.equal(score.meetsRatio(0.549, army), true);
  // Without a rule: two decimals, rounded, at or under passes.
  assert.equal(score.meetsRatio(0.55, { waistToHeightMax: 0.55 }), true);
});

test('Navy BCA: four decimals cut off, 0.5499 passes, then the official body fat table', () => {
  const navy = load('website/src/data/tools/body-comp/navy.ts');
  const rule = navy.standard.waistToHeightRule;
  assert.deepEqual(rule, { decimals: 4, truncate: true, strictlyBelow: true });
  assert.equal(score.meetsRatio(score.waistToHeight(0.54999 * 1000, 1000, rule), navy.standard), true);
  assert.equal(score.meetsRatio(0.55, navy.standard), false);
  assert.equal(typeof navy.lookupBodyFat, 'function');
  // Every row of the table is ordered: body fat never falls as weight rises.
  for (const sex of ['male', 'female']) for (const row of navy.bodyFatTable[sex]) {
    const steps = row.slice(4);
    for (let i = 1; i < steps.length; i += 1) assert.ok(steps[i] >= steps[i - 1], `${sex} diff ${row[0]} steps ascend`);
    assert.equal(navy.navyBodyFatPercent(sex, row[0], row[1]), row[3], `${sex} diff ${row[0]} lowest weight gives the base value`);
  }
});

test('Marine body composition: 0.52 or lower passes, then the neck/waist/hip tape test', () => {
  const mc = load('website/src/data/tools/body-comp/marine-corps.ts');
  const st = mc.standard;
  assert.equal(st.waistToHeightMax, 0.52);
  assert.equal(score.meetsRatio(0.52, st), true, 'exactly 0.52 passes, as the order\'s own table does');
  assert.equal(score.meetsRatio(0.5201, st), false);
  assert.deepEqual(st.bodyFatAfterRatio, { male: ['neck'], female: ['neck', 'hip'] });
  // The published max-waist table agrees with the ratio: each max waist ÷ height is at or under 0.52.
  for (const [h, w] of mc.maxWaistByHeight) assert.ok(w / h <= 0.52 + 1e-9, `${h} in → ${w} in stays within 0.52`);
  // Tape test: a 70 in man with a 36 in abdomen and 16 in neck → 86.01·log10(20) − 70.041·log10(70) + 36.76 ≈ 19
  assert.equal(mc.lookupBodyFat('male', { heightIn: 70, waistIn: 36, neckIn: 16 }), 19);
  assert.equal(mc.lookupBodyFat('female', { heightIn: 65, waistIn: 30, neckIn: 13 }), null, 'a woman needs a hip measurement');
});

test('every rank has an insignia drawing, except the entry grades that wear none', () => {
  const { ranks } = load('website/src/data/tools/reference/ranks.ts');
  const { insigniaSvg } = load('website/src/data/tools/insignia.ts');
  const none = new Set(['army PVT', 'marine-corps Pvt', 'navy SR', 'coast-guard SR', 'air-force AB', 'space-force Spc1']);
  for (const r of ranks) {
    const svg = insigniaSvg(r);
    if (none.has(`${r.branch} ${r.abbr}`)) assert.equal(svg, null, `${r.branch} ${r.abbr} wears no insignia`);
    else {
      assert.ok(svg && svg.startsWith('<svg') && svg.includes('</svg>'), `${r.branch} ${r.abbr} has a drawing`);
      assert.doesNotMatch(svg, /NaN|undefined/, `${r.branch} ${r.abbr} drawing has real coordinates`);
    }
  }
});

// ─── Hardening from audit run-12 ───────────────────────────────────────────────
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.ts') ? [path.join(dir, e.name)] : []));

test('every source, citation and provenance link in the tools data is https', () => {
  // URLs render as href without a scheme check, so the data must never carry javascript: or http:.
  // Checks the loaded values, so template-built URLs are checked as they really render.
  const urls = [];
  const collect = (v, where) => {
    if (Array.isArray(v)) v.forEach((x) => collect(x, where));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (k === 'url' && typeof x === 'string') urls.push([where, x]); else collect(x, where); }
  };
  for (const file of walk(site)) {
    const rel = path.relative(path.join(__dirname, '..'), file);
    if (/catalog|explore|registry|insignia(-images)?\.ts$|score\.ts$|(pay-helpers|job-pages)\.ts$/.test(rel)) continue;
    collect(load(rel), rel);
  }
  assert.ok(urls.length > 100, `found ${urls.length} links`);
  for (const [where, url] of urls) assert.match(url, /^https:\/\//, `${where}: ${url}`);
});

test('every ribbon stripe colour is a plain hex value', () => {
  // Colours go straight into an SVG fill attribute.
  const file = path.join(site, 'reference', 'ribbons.ts');
  if (!fs.existsSync(file)) return;
  const { ribbonPatterns } = load('website/src/data/tools/reference/ribbons.ts');
  for (const [name, p] of Object.entries(ribbonPatterns)) {
    for (const [color, width] of p.stripes) {
      assert.match(color, /^#[0-9a-fA-F]{6}$/, `${name}: ${color}`);
      assert.ok(Number.isFinite(width) && width > 0, `${name}: width ${width}`);
    }
    assert.ok(Math.abs(p.stripes.reduce((n, [, w]) => n + w, 0) - 44) < 1e-6, `${name} is 44 units wide`);
  }
});

test('Medal of Honor entries join to a real rank, at most five per rank, short stories', () => {
  const dir = path.join(site, 'reference', 'honorees');
  if (!fs.existsSync(dir)) return;
  const { ranks } = load('website/src/data/tools/reference/ranks.ts');
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
    const { honorees } = load(`website/src/data/tools/reference/honorees/${file}`);
    const perRank = {};
    for (const h of honorees) {
      assert.ok(ranks.some((r) => r.branch === h.branch && r.abbr === h.abbr), `${file}: ${h.name} rank ${h.abbr} exists`);
      perRank[h.abbr] = (perRank[h.abbr] ?? 0) + 1;
      assert.match(h.source.url, /^https:\/\//, `${h.name} source is https`);
      const words = h.story.trim().split(/\s+/).length;
      assert.ok(words >= 15 && words <= 90, `${h.name}: story is ${words} words`);
      assert.ok(h.year >= 1861 && h.year <= 2026, `${h.name}: year ${h.year}`);
    }
    for (const [abbr, n] of Object.entries(perRank)) assert.ok(n <= 5, `${file}: ${abbr} has ${n}`);
  }
});

test('every medal has a unique page, real awards and real device links', () => {
  const { medals } = load('website/src/data/tools/reference/medals.ts');
  const { devices } = load('website/src/data/tools/reference/devices.ts');
  const awardNames = new Set(['army', 'marine-corps', 'navy', 'air-force', 'space-force', 'coast-guard']
    .flatMap((b) => load(`website/src/data/tools/reference/awards/${b}.ts`).awards.map((a) => a.name)));
  const slugs = new Set(medals.map((m) => m.slug));
  assert.equal(slugs.size, medals.length, 'unique slugs');
  for (const m of medals) {
    assert.match(m.slug, /^[a-z0-9-]+$/);
    assert.ok(m.criteria.length && m.branches.length, `${m.slug} has criteria and branches`);
    assert.ok(m.cfr || (m.unverified ?? []).length, `${m.slug} has a source or says what to confirm`);
    for (const n of m.awardNames) assert.ok(awardNames.has(n), `${m.slug}: ${n} is in an awards list`);
  }
  for (const d of devices) for (const s of d.medals) assert.ok(slugs.has(s), `${d.slug}: ${s}`);
});

test('every medal picture exists, is keyed to a medal and links to its Commons record', () => {
  const { medals } = load('website/src/data/tools/reference/medals.ts');
  const { medalImages } = load('website/src/data/tools/medal-images.ts');
  const known = new Set([...medals.map((m) => m.slug), 'medal-of-honor-navy', 'medal-of-honor-air-force']);
  for (const [key, img] of Object.entries(medalImages)) {
    assert.ok(known.has(key), `${key} is a medal`);
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'website', 'public', img.src)), img.src);
    assert.match(img.page, /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/, key);
  }
});

test('dictionary entries have unique anchors and short meanings', () => {
  const { terms, termId } = load('website/src/data/tools/reference/dictionary.ts');
  assert.ok(terms.length > 200, `${terms.length} terms`);
  const ids = terms.map(termId);
  assert.deepEqual(ids.filter((x, i) => ids.indexOf(x) !== i), [], 'no repeated anchors');
  for (const t of terms) assert.ok(t.meaning.length > 2 && t.meaning.length < 260, t.term);
});

test('every job write-up belongs to one real job, matched by category and code', () => {
  const branches = ['army', 'marine-corps', 'navy', 'air-force', 'space-force', 'coast-guard'];
  for (const b of branches) {
    const { jobs } = load(`website/src/data/tools/reference/jobs/${b}.ts`);
    const { details } = load(`website/src/data/tools/reference/job-details/${b}.ts`);
    const real = new Set(jobs.filter((j) => j.code).map((j) => `${j.category}|${j.code}`));
    for (const [key, d] of Object.entries(details)) {
      assert.ok(real.has(key), `${b}: ${key}`);
      assert.ok(d.summary.length > 60 && d.duties.length >= 1 && d.duties.length <= 6, `${b}: ${key} is complete`);
      assert.ok(['army-10c', 'army-3', 'dafecd', 'dafocd', 'navmc', 'earlier'].includes(d.src), `${b}: ${key} source`);
      if (d.facts) assert.equal(d.src, 'army-10c', `${b}: ${key} requirements only come from the current manual`);
      if (d.facts?.score) assert.match(d.facts.score, /^[A-Z]{2} \d{2,3}$/);
    }
  }
});

test('job pages have unique addresses, and reused codes keep their own job', () => {
  const { jobPages, jobHref, jobDetail, branchJobs } = load('website/src/data/tools/job-pages.ts');
  const hrefs = jobPages.map((p) => jobHref(p.job));
  assert.equal(new Set(hrefs).size, hrefs.length, 'unique addresses');
  assert.ok(hrefs.length > 1000, `${hrefs.length} job pages`);
  const army = branchJobs('army');
  const find = (category, code) => army.find((j) => j.category === category && j.code === code);
  assert.match(jobHref(find('enlisted', '15B')), /powerplant/);
  assert.notEqual(jobHref(find('officer', '15B')), jobHref(find('enlisted', '15B')));
  assert.equal(jobDetail(find('enlisted', '12B')).facts.score, 'CO 82');
  for (const j of branchJobs('coast-guard').filter((x) => !x.code)) assert.equal(jobHref(j), null, `${j.title} has no code, so no page`);
  const { armyJobSummaries } = load('website/src/data/tools/reference/army-job-summaries.ts');
  for (const v of Object.values(armyJobSummaries)) assert.match(v.url, /^https:\/\/www\.goarmy\.com\//);
});

test('pay steps start at the lowest years of service, not at JavaScript key order', () => {
  const { pay2026, paySteps } = load('website/src/data/tools/reference/pay.ts');
  assert.deepEqual(paySteps('E-5')[0], ['under2', 3342.90]);
  for (const row of pay2026.rows) {
    const pays = paySteps(row.grade).map((s) => s[1]);
    assert.equal(pays[0], Math.min(...pays), `${row.grade} starts at its lowest pay`);
  }
});

test('extra job content belongs to a job with a write-up, and OPAT scores match its physical demands', () => {
  const { jobMore } = load('website/src/data/tools/reference/job-more.ts');
  const standard = { Heavy: [160, 450, 160, 43], Significant: [140, 400, 140, 40], Moderate: [120, 350, 120, 36] };
  const details = {};
  for (const [key, more] of Object.entries(jobMore)) {
    const [branch, category, code] = key.split('|');
    details[branch] ??= load(`website/src/data/tools/reference/job-details/${branch}.ts`).details;
    const d = details[branch][`${category}|${code}`];
    assert.ok(d, `${key} has a write-up`);
    if (more.opat) assert.deepEqual([more.opat.jump, more.opat.throw, more.opat.deadlift, more.opat.run], standard[d.facts.demands], `${key} OPAT`);
    if (more.opat || more.asi || more.school || more.clearance || more.levels) assert.equal(d.src, 'army-10c', `${key} Army facts come from the manual`);
    if (more.ladder || more.know || more.path) assert.equal(branch, 'air-force', key);
  }
});

test('medal rules are dated, and order of wear only links real medal pages', () => {
  const { medals } = load('website/src/data/tools/reference/medals.ts');
  const { medalMore } = load('website/src/data/tools/reference/medal-more.ts');
  const { medalPlaces, awardHref } = load('website/src/data/tools/medal-order.ts');
  const bySlug = new Map(medals.map((m) => [m.slug, m]));
  for (const [slug, more] of Object.entries(medalMore)) {
    assert.ok(bySlug.get(slug)?.cfr, `${slug} is a medal in the regulation`);
    assert.doesNotMatch(JSON.stringify(more), /\bolder (Army )?(regulation|rule)|\bcurrent(ly)? (rule|regulation)/i, slug);
  }
  const dsc = medalPlaces(bySlug.get('distinguished-service-cross'));
  assert.equal(dsc.length, 1);
  assert.equal(dsc[0].place, 2);
  assert.equal(dsc[0].above.href, '/reference/medals/medal-of-honor/');
  assert.equal(awardHref('navy', 'Distinguished Service Medal'), null, 'the Navy medal is not the Army one');
  for (const m of medals) for (const p of medalPlaces(m)) for (const x of [p.above, p.below]) if (x?.href) assert.ok(bySlug.has(x.href.split('/')[3]), x.href);
});

test('no generated page text contains markup or hidden characters', () => {
  // This text came from outside sources and was rewritten, so treat it as untrusted.
  const files = ['job-more', 'medal-more', 'army-job-summaries', ...['army', 'marine-corps', 'navy', 'air-force', 'space-force', 'coast-guard'].map((b) => `job-details/${b}`)];
  const check = (v, where) => {
    if (typeof v === 'string') assert.doesNotMatch(v, /[<>]|[\u0000-\u001f\u007f​-‏‪-‮⁠-⁩﻿-]|javascript:/i, `${where}: ${v.slice(0, 60)}`);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) check(x, `${where}.${k}`);
  };
  for (const f of files) check({ ...load(`website/src/data/tools/reference/${f}.ts`) }, f);
});

test('Marine facts follow NAVMC 1200.1M and the messages that changed it', () => {
  const { jobMore } = load('website/src/data/tools/reference/job-more.ts');
  const { details } = load('website/src/data/tools/reference/job-details/marine-corps.ts');
  const { obsoleteMos, MARADMINS } = load('website/src/data/tools/reference/mos-status.ts');
  const { branchJobs, jobHref } = load('website/src/data/tools/job-pages.ts');
  const marines = Object.entries(jobMore).filter(([k]) => k.startsWith('marine-corps|'));
  // The two lists as printed in the manual's glossary (page xii).
  const ist = '0311 0313 0321 0331 0341 0352 0811 0842 0844 0847 0861 1371 1834 2131 2143 2147 7212'.split(' ');
  const mcs = '0302 0303 0307 0311 0313 0321 0331 0341 0352 0802 0811 0842 0844 0847 0861 1302 1371 1803 1834 2131 2143 2147 7204 7212'.split(' ');
  // Added to both by MARADMIN 296/26.
  ist.push('0315');
  mcs.push('0315');
  for (const [key, more] of marines) {
    const [, category, code] = key.split('|');
    if (more.mos.updated) assert.ok(MARADMINS[more.mos.updated] && !more.mos.changed, `${key} links to its message`);
    assert.equal(details[`${category}|${code}`]?.src, 'navmc', `${key} comes from the manual`);
    assert.equal(!!more.mos.ist, category === 'enlisted' && ist.includes(code), `${key} Initial Strength Test`);
    assert.equal(!!more.mos.mcs, mcs.includes(code), `${key} Classification Standards`);
    for (const [area, min] of more.mos.score ?? []) assert.ok(['GT', 'CL', 'EL', 'MM'].includes(area) && min >= 80 && min <= 140, `${key} ${area} ${min}`);
    if (more.mos.changed) {
      for (const f of ['score', 'clearance', 'citizen', 'color', 'needs']) assert.equal(more.mos[f], undefined, `${key} must not show the replaced ${f}`);
      assert.ok(!more.need && !more.train, `${key} must not show replaced requirements`);
    }
  }
  assert.deepEqual(jobMore['marine-corps|enlisted|0311'].mos.score, [['CL', 90], ['GT', 90]]);
  const row = (code) => jobMore[`marine-corps|enlisted|${code}`];
  for (const [code, id] of [['0315', '296/26'], ['0369', '296/26'], ['0913', '296/26'], ['0557', '470/26'], ['6053', '518/26']]) assert.equal(row(code).mos.updated, id, `${code} follows MARADMIN ${id}`);
  assert.deepEqual(row('0315').mos.score, [['GT', 95], ['EL', 100], ['CL', 100]]);
  assert.match(row('0369').need.join(' '), /0311, 0315, 0331, 0341 or 0352/);
  assert.ok(row('0913').mos.needs.includes('0315'));
  assert.deepEqual(row('6053').mos.needs, ['6113', '6153', '6173', '6323']);
  assert.match(row('6053').train[0], /On-the-job training is no longer/);
  assert.equal(obsoleteMos.size, 36);
  for (const key of obsoleteMos) assert.ok(!details[key], `${key} is obsolete, so it has no page`);
  const scout = branchJobs('marine-corps').find((j) => j.code === '0315');
  assert.equal(scout.title, 'Scout');
  assert.equal(jobHref(scout), '/reference/jobs/marine-corps/0315-scout/');
  const integrator = branchJobs('marine-corps').find((j) => j.code === '0557' && j.category === 'enlisted');
  assert.equal(jobHref(integrator), '/reference/jobs/marine-corps/0557-total-force-integrator-staff-non-commissioned-officer/');
  assert.equal(row('0557').mos.type, 'PMOS');
  assert.equal(row('0557').mos.clearance, undefined, 'the clearance rule is only listed for Marines selected after October 1, 2026');
  assert.match(row('0557').need.join(' '), /selected after October 1, 2026 must have a fully adjudicated Top Secret\/SCI/);
  assert.match(row('0557').train.join(' '), /GF1101.*GF1102.*JD1102.*JD2101.*A14L232/);
  const redirects = fs.readFileSync(path.join(__dirname, '..', 'website', 'public', '_redirects'), 'utf8');
  assert.doesNotMatch(redirects, /0557/, 'a redirect would hide the 0557 page');
});

test('homepage search puts the best match first and only opens pages on this site', () => {
  const { indexRows, search } = load('website/src/data/tools/search.ts');
  const rows = [
    ['PFT', 'Dictionary', '/reference/military-dictionary/#pft', 'Physical Fitness Test'],
    ['Marine Corps PFT calculator', 'Fitness tests', '/tools/marine-corps/pft-calculator/'],
    ['0311 Rifleman', 'Marine Corps MOS', '/reference/jobs/marine-corps/0311-rifleman/'],
    ['Sergeant (Sgt)', 'Marine Corps rank, E-5', '/reference/ranks/marine-corps/sergeant/'],
    ['Purple Heart', 'Medal', '/reference/medals/purple-heart/'],
  ];
  const entries = indexRows(rows);
  const first = (q) => search(entries, q)[0]?.[0];
  assert.equal(first('0311'), '0311 Rifleman');
  assert.equal(first('pft'), 'Marine Corps PFT calculator', 'a calculator comes before the dictionary');
  assert.equal(first('usmc pft'), 'Marine Corps PFT calculator');
  for (const q of ['E-5', 'e5', 'e 5']) assert.equal(first(q), 'Sergeant (Sgt)', q);
  assert.equal(first(' PURPLE  heart '), 'Purple Heart');
  for (const q of ['', '   ', '<>', 'zzzz']) assert.equal(search(entries, q).length, 0, JSON.stringify(q));
  const unsafe = [['a', 'b', 'javascript:alert(1)'], ['a', 'b', '//evil.example/'], ['a', 'b', '/\\evil.example'], ['a', 'b', 'https://evil.example/'], ['a', 'b'], ['a', 1, '/x/'], null, 'text'];
  assert.equal(indexRows(unsafe).length, 0);
  for (const bad of [null, {}, 'x', 3]) assert.deepEqual(indexRows(bad), []);
});

test('comics are gone from the website', () => {
  const site = path.join(__dirname, '..', 'website');
  assert.ok(!fs.existsSync(path.join(site, 'public', 'comics')));
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  for (const file of walk(path.join(site, 'src')).filter((f) => /\.(astro|tsx?|css)$/.test(f))) {
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /\bc[oó]mics?\b|ComicGallery/i, file);
  }
});

test('every folder in a page address has its own page', () => {
  // So /reference/jobs/army/ never sits under a broken /reference/. A folder is covered by
  // index.astro, by a file with its name, or by a [param] page beside it.
  const pages = path.join(__dirname, '..', 'website', 'src', 'pages');
  const exists = (...p) => fs.existsSync(path.join(...p));
  const check = (dir) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory());
    for (const e of entries) {
      const full = path.join(dir, e.name);
      const dynamic = fs.readdirSync(dir).filter((n) => n.startsWith('['));
      const covered = exists(full, 'index.astro') || exists(dir, `${e.name}.astro`)
        || dynamic.some((n) => n.endsWith('.astro') || exists(dir, n, 'index.astro'));
      assert.ok(covered, `${path.relative(pages, full)} has pages below it but no page of its own`);
      check(full);
    }
  };
  check(pages);
  assert.ok(exists(pages, 'reference', 'index.astro') && exists(pages, 'heritage', 'index.astro'));
});

test('page links end with a slash, and the 404 page stays out of search results', () => {
  // Pages are served at /support/, so a link to /support costs every visitor a redirect.
  const site = path.join(__dirname, '..', 'website');
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  for (const file of walk(path.join(site, 'src')).filter((f) => /\.(astro|tsx?)$/.test(f))) {
    const bad = fs.readFileSync(file, 'utf8').match(/href(?:=|: )["']\/[a-z0-9/-]*[a-z0-9-]["']/g);
    assert.equal(bad, null, `${path.relative(site, file)}: ${bad}`);
  }
  const redirects = fs.readFileSync(path.join(site, 'public', '_redirects'), 'utf8').split('\n').filter((l) => l.startsWith('/'));
  for (const line of redirects) assert.match(line.split(/\s+/)[1], /(\/|\.xml)$/, line);
  assert.match(fs.readFileSync(path.join(site, 'src', 'pages', '404.astro'), 'utf8'), /<BaseLayout[^>]* noindex>/);
});

test('a failed test earns no class, and a short total is told apart from a failed event', () => {
  const event = (id, rows) => ({ id, name: id, unit: 'reps', better: 'higher', brackets: [{ sex: 'any', ageMin: 17, ageMax: 99, points: rows }] });
  const fitness = {
    id: 't', short: 'T', maxPoints: 200, bySex: false,
    slots: [
      { id: 'a', label: 'A', minimumPoints: 40, options: [event('a', [[5, 40], [10, 70], [20, 100]])] },
      { id: 'b', label: 'B', minimumPoints: 40, options: [event('b', [[5, 40], [10, 70], [20, 100]])] },
    ],
    passingTotal: [{ sex: 'any', ageMin: 17, ageMax: 99, points: 120 }],
    classes: [{ min: 180, label: '1st Class' }, { min: 100, label: '2nd Class' }],
  };
  const run = (a, b) => score.scoreTest(fitness, 'male', 25, { a: { eventId: 'a', value: a }, b: { eventId: 'b', value: b } });
  // One event maxed, the other blank: 100 points, but an event minimum is failed.
  assert.deepEqual([run(20, null).total, run(20, null).passing, run(20, null).className, run(20, null).shortOfTotal], [100, false, null, null]);
  // Both minimums met, total under the line.
  assert.deepEqual([run(5, 5).total, run(5, 5).passing, run(5, 5).className, run(5, 5).shortOfTotal], [80, false, null, 120]);
  assert.deepEqual([run(20, 20).passing, run(20, 20).className, run(20, 20).shortOfTotal], [true, '1st Class', null]);
});
