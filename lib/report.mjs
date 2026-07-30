// Report rendering: colors, mascot banner, grade, verdict.

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code) => (txt) => (useColor ? `\x1b[${code}m${txt}\x1b[0m` : txt);

export const purple = paint('38;5;141');
export const dim = paint('2');
export const bold = paint('1');
export const red = paint('31');
export const orange = paint('38;5;208');
export const yellow = paint('33');
export const green = paint('32');
export const cyan = paint('36');

export const SEV = { high: '🔴', med: '🟠', low: '🟡' };
const SEV_PAINT = { high: red, med: orange, low: yellow };
const SEV_LABEL = { high: 'CRITICAL', med: 'WARNING', low: 'NOTE' };
const SEV_ORDER = ['high', 'med', 'low'];

// Terminal width, clamped: long rule descriptions wrapping mid-word is the
// main thing that made the old report look messy on narrow terminals.
const width = () => Math.min(process.stdout.columns || 80, 100);

// Occurrences shown per rule. Real codebases hit one rule 200×; dumping all of
// them buries the report. Full list is always in --json.
const MAX_OCCURRENCES = 6;

// Truncate from the left — the tail of a path (file:line) is the useful part.
function fitPath(text, max) {
  return text.length <= max ? text : '…' + text.slice(text.length - max + 1);
}

// Vitals monitor: the heartbeat IS the verdict. Healthy codebases get a steady
// rhythm; the trace flattens as the score drops, flatlining near zero.
const MONITOR_WIDTH = 24;
const BEAT = '╌╱╲╌';

function heartbeat(score) {
  const beats = Math.round((score / 100) * (MONITOR_WIDTH / BEAT.length));
  return BEAT.repeat(beats).padEnd(MONITOR_WIDTH, '╌');
}

const HEALTH = (score) =>
  score >= 90 ? 'Healthy' : score >= 75 ? 'Good' : score >= 60 ? 'Fair' : score >= 40 ? 'Poor' : 'Critical';

const BAR_SEGMENTS = 24;

function bar(score) {
  const filled = Math.round((score / 100) * BAR_SEGMENTS);
  return gradePaint(score)('▰'.repeat(filled)) + dim('▱'.repeat(BAR_SEGMENTS - filled));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Restore the cursor even if the run dies mid-animation.
process.on('exit', () => process.stdout.isTTY && process.stdout.write('\x1B[?25h'));

export async function banner(srcLabel, profile, structure, score, counts) {
  const gp = gradePaint(score);
  const field = (label, value) => `${dim(label.padEnd(10))}${value}`;

  let structLine = '';
  if (structure?.modules > 0) {
    const n = structure.modules;
    const shaped = Math.min(structure.withDomain, structure.withApplication);
    structLine = field(
      'structure',
      shaped > 0
        ? `${green(`${shaped}/${n} modules DDD-shaped`)} ${dim('(domain/ + application/)')}`
        : `${n} feature module${n === 1 ? '' : 's'}, ${dim('no DDD layers yet')}`,
    );
  }

  const edge = '─'.repeat(MONITOR_WIDTH + 2);
  console.log('');
  console.log(`  ${bold(purple('nestjs-ddd-doctor'))} ${dim('· NestJS architecture check-up')}`);
  console.log('');
  console.log(
    `  ${dim('┌' + edge + '┐')}   ` +
      `${gp(bold(String(score)))}${dim('/100')}   ${gp(bold(grade(score)))} ${dim('·')} ${gp(HEALTH(score))}`,
  );
  // Live monitor: the trace scrolls like a real ECG while the bar fills, then
  // settles on this score's own rhythm. TTY only — piped output stays static.
  const filledTarget = Math.round((score / 100) * BAR_SEGMENTS);
  const row = (trace, filled) =>
    `  ${dim('│')} ${gp(trace)} ${dim('│')}   ` +
    gp('▰'.repeat(filled)) +
    dim('▱'.repeat(BAR_SEGMENTS - filled));

  if (process.stdout.isTTY && !process.env.NO_ANIMATION) {
    const tape = BEAT.repeat(Math.ceil(MONITOR_WIDTH / BEAT.length) + 1);
    process.stdout.write('\x1B[?25l');
    for (let k = 1; k <= 18; k++) {
      const off = k % BEAT.length;
      process.stdout.write(
        `\r${row(tape.slice(off, off + MONITOR_WIDTH), Math.round((filledTarget * k) / 18))}`,
      );
      await sleep(45);
    }
    process.stdout.write('\x1B[?25h\r');
  }
  console.log(row(heartbeat(score), filledTarget));
  console.log(
    `  ${dim('└' + edge + '┘')}   ` +
      `${red(`🔴 ${counts.high}`)}  ${orange(`🟠 ${counts.med}`)}  ${yellow(`🟡 ${counts.low}`)}`,
  );
  console.log('');
  console.log(`  ${field('patient', srcLabel)}`);
  console.log(`  ${field('profile', profile === 'strict' ? cyan('strict DDD') : 'pragmatic')}`);
  if (structLine) console.log(`  ${structLine}`);
  console.log('');
}

export function grade(score) {
  if (score >= 98) return 'A+';
  if (score >= 90) return 'A';
  if (score >= 75) return 'B';
  if (score >= 60) return 'C';
  if (score >= 40) return 'D';
  return 'F';
}

function gradePaint(score) {
  return score >= 90 ? green : score >= 60 ? yellow : score >= 40 ? orange : red;
}

export function verdict(score) {
  if (score >= 90) return green('Clean bill of health. Keep it up.');
  if (score >= 70) return yellow('Minor symptoms — worth a look.');
  if (score >= 40) return orange('Needs treatment. Start with the 🔴 findings.');
  return red('Urgent care required. The 🔴 findings are bleeding layers.');
}

export function printReport(findings, score) {
  const byRule = new Map();
  for (const f of findings) {
    if (!byRule.has(f.rule.id)) byRule.set(f.rule.id, []);
    byRule.get(f.rule.id).push(f);
  }

  const W = width();

  for (const sev of SEV_ORDER) {
    const rules = [...byRule.entries()].filter(([, list]) => list[0].rule.sev === sev);
    if (rules.length === 0) continue;

    const hits = rules.reduce((n, [, list]) => n + list.length, 0);
    const head = `${SEV[sev]} ${SEV_LABEL[sev]} `;
    const tail = `${hits} finding${hits === 1 ? '' : 's'}`;
    const rule = '─'.repeat(Math.max(1, W - 2 - head.length - tail.length - 1));
    console.log(`  ${SEV_PAINT[sev](bold(head))}${dim(rule)} ${dim(tail)}`);
    console.log('');

    for (const [id, list] of rules) {
      console.log(`  ${SEV_PAINT[sev](bold(id))} ${dim(`×${list.length}`)}`);
      console.log(`  ${dim(list[0].rule.desc)}`);
      for (const f of list.slice(0, MAX_OCCURRENCES)) {
        console.log(dim(`    ${fitPath(`${f.file}:${f.line}`, W - 4)}`));
      }
      if (list.length > MAX_OCCURRENCES) {
        console.log(dim(`    … +${list.length - MAX_OCCURRENCES} more (--json for the full list)`));
      }
      console.log('');
    }
  }

  if (findings.length === 0) console.log(`  ${green('✅ No findings.')}\n`);

  console.log(`  ${dim('─'.repeat(W - 2))}`);
  console.log(`  ${verdict(score)}`);
  console.log(`  ${dim('score = 100 − per-rule log-damped penalty')}`);

  // When one rule drives most of the damage, say so: it's one systematic
  // decision to fix, not N scattered problems.
  const penalties = [...byRule.entries()].map(([id, list]) => ({
    id,
    p: rulePenalty(list[0].rule.sev, list.length),
    count: list.length,
  }));
  const total = penalties.reduce((a, b) => a + b.p, 0);
  const top = penalties.sort((a, b) => b.p - a.p)[0];
  if (top && total > 0 && top.p / total > 0.45 && top.count >= 10) {
    console.log(
      `  ${cyan(`💡 ${top.id} (${top.count}×) drives most of the score — likely ONE systematic pattern; one refactor decision fixes it.`)}`,
    );
  }
  console.log('');
}

// Scoring: per-RULE penalty with logarithmic damping + a cap.
//
//   penalty(rule) = weight × (1 + log2(count)), capped
//   weights: 🔴 10 / 🟠 4 / 🟡 1 · caps: 🔴 30 / 🟠 18 / 🟡 8
//
// Rationale: 200 hits of one rule are usually ONE systematic decision
// (e.g. "use cases inject the concrete repo"), not 200 independent sins.
// Linear scoring nukes any large codebase to 0 and stops differentiating;
// log damping keeps the score meaningful while still punishing spread.
const SEV_WEIGHT = { high: 10, med: 4, low: 1 };
const SEV_CAP = { high: 30, med: 18, low: 8 };

export function rulePenalty(sev, count) {
  if (count === 0) return 0;
  return Math.min(SEV_CAP[sev], SEV_WEIGHT[sev] * (1 + Math.log2(count)));
}

export function computeScore(findings) {
  const byRule = new Map();
  for (const f of findings) {
    byRule.set(f.rule.id, { sev: f.rule.sev, count: (byRule.get(f.rule.id)?.count ?? 0) + 1 });
  }
  let penalty = 0;
  for (const { sev, count } of byRule.values()) penalty += rulePenalty(sev, count);
  return Math.max(0, Math.round(100 - penalty));
}
