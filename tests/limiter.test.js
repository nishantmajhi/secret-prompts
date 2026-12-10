"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { limiter: L } = require("../secret.js");

const T0 = Date.UTC(2026, 9, 17, 12, 0, 0);
const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;

function failTimes(n, now = T0, state = L.fresh()) {
  for (let i = 0; i < n; i++) state = L.recordFailure(state, now);
  return state;
}

test("the first three wrong passwords cost nothing", () => {
  for (let n = 1; n <= 2; n++) assert.equal(L.waitMs(failTimes(n), T0), 0, `${n}`);
});

test("then the lock doubles from 30 seconds and stops at an hour", () => {
  const waits = [];
  for (let n = 3; n <= 12; n++) waits.push(L.waitMs(failTimes(n), T0));
  assert.deepEqual(waits, [30 * SEC, 1 * MIN, 2 * MIN, 4 * MIN, 8 * MIN, 16 * MIN, 32 * MIN, HOUR, HOUR, HOUR]);
});

test("the lock counts down and ends", () => {
  const s = failTimes(3);
  assert.equal(L.waitMs(s, T0 + 10 * SEC), 20 * SEC);
  assert.equal(L.waitMs(s, T0 + 30 * SEC), 0);
  assert.equal(L.waitMs(s, T0 + HOUR), 0);
});

test("failures keep counting after a lock ends", () => {
  let s = failTimes(3);
  s = L.recordFailure(s, T0 + 31 * SEC);
  assert.equal(s.failures, 4);
  assert.equal(L.waitMs(s, T0 + 31 * SEC), MIN);
});

test("a day without a wrong password starts the count again", () => {
  const s = failTimes(5);
  const later = T0 + L.FORGET_MS;
  assert.equal(L.recordFailure(s, later).failures, 1);
  assert.equal(L.recordFailure(s, later - 1).failures, 6);
  assert.deepEqual(L.parse(JSON.stringify(s), later), L.fresh());
});

test("stored state survives a reload", () => {
  const s = failTimes(4);
  assert.deepEqual(L.parse(JSON.stringify(s), T0 + SEC), s);
});

test("unreadable stored state is a fresh start", () => {
  for (const text of [null, "", "{", "null", "42", '"x"', "[]", '{"failures":"lots"}']) {
    const s = L.parse(text, T0);
    assert.equal(L.waitMs(s, T0), 0, String(text));
    assert.ok(s.failures >= 0);
  }
  assert.deepEqual(L.parse('{"failures":-3,"until":-1,"last":NaN}', T0), L.fresh());
});

test("a lock set further ahead than an hour is cut to an hour", () => {
  const s = L.parse(JSON.stringify({ failures: 9, last: T0, until: T0 + 365 * 24 * HOUR }), T0);
  assert.equal(L.waitMs(s, T0), HOUR);
});

test("a last failure in the future (a clock set back) is treated as now", () => {
  const s = L.parse(JSON.stringify({ failures: 4, last: T0 + 10 * HOUR, until: 0 }), T0);
  assert.equal(s.last, T0);
  assert.equal(L.recordFailure(s, T0).failures, 5);
});
