// node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { banner, computeScore, rulePenalty, grade } from '../lib/report.mjs';

// Capture everything the banner writes, with a fake TTY so the animation runs.
async function render({ tty, score }) {
  const out = [];
  const realWrite = process.stdout.write.bind(process.stdout);
  const realLog = console.log;
  const realTTY = process.stdout.isTTY;
  // The test runner writes its own TAP output through stdout during the async
  // animation window — capture only the banner's writes, pass the rest through.
  const mine = (s) => s.startsWith('\r') || s.startsWith('\x1B[?25');
  process.stdout.write = (s, ...rest) =>
    mine(String(s)) ? (out.push(String(s)), true) : realWrite(s, ...rest);
  console.log = (s = '') => out.push(s + '\n');
  process.stdout.isTTY = tty;
  try {
    await banner('src', 'pragmatic', { modules: 0 }, score, { high: 1, med: 0, low: 0 });
  } finally {
    process.stdout.write = realWrite;
    console.log = realLog;
    process.stdout.isTTY = realTTY;
  }
  return out;
}

test('piped output is a single static frame', async () => {
  const out = await render({ tty: false, score: 42 });
  assert.equal(out.filter((s) => s.startsWith('\r')).length, 0, 'no redraws when piped');
  assert.equal(out.some((s) => s.includes('\x1B[?25l')), false, 'cursor untouched when piped');
});

test('TTY animates, then settles on the score rhythm and restores the cursor', async () => {
  const out = await render({ tty: true, score: 40 });
  const joined = out.join('');
  assert.ok(out.filter((s) => s.startsWith('\r')).length > 5, 'redraws frames');
  assert.ok(joined.includes('\x1B[?25l') && joined.includes('\x1B[?25h'), 'hides then restores cursor');

  // The settled trace (last non-frame line with a trace): 40/100 → 2 of 6 beats.
  const settled = out.filter((s) => !s.startsWith('\r') && s.includes('╌')).at(-1);
  assert.equal((settled.match(/╱╲/g) ?? []).length, 2);
});

test('score 0 flatlines, 100 beats all the way', async () => {
  const dead = (await render({ tty: false, score: 0 })).join('');
  const alive = (await render({ tty: false, score: 100 })).join('');
  assert.equal((dead.match(/╱╲/g) ?? []).length, 0);
  assert.equal((alive.match(/╱╲/g) ?? []).length, 6);
});

test('scoring stays log-damped and grades line up', () => {
  assert.equal(computeScore([]), 100);
  assert.equal(grade(100), 'A+');
  // 200 hits of one rule are one systematic decision, not 200 sins: capped.
  assert.equal(rulePenalty('high', 200), 30);
  assert.ok(rulePenalty('high', 2) < rulePenalty('high', 20));
});
