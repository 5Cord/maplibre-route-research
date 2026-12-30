import test from "node:test";
import assert from "node:assert/strict";
import { arc, errors, zoomStep, sample } from "../src/geometry.ts";
import { MercatorCoordinate } from "maplibre-gl";
test("Дуга 84° пересекает границу полярной зоны", () => {
  const leg = arc([-45, 84], [45, 84]);
  assert.ok(leg.at(0.5)[1] > 85.74);
});
test("Короткий путь через антимеридиан", () => {
  const leg = arc([179, 0], [-179, 0]);
  assert.ok(Math.abs(leg.degrees - 2) < 1e-8);
  assert.equal(Math.abs(leg.at(0.5)[0]), 180);
});
test("Совпадающие точки и антиподы", () => {
  assert.equal(arc([0, 5], [0, 5]).degrees, 0);
  assert.throws(() => arc([0, 0], [180, 0]));
});
test("Шаг портала", () =>
  assert.deepEqual([2, 4, 8, 9, 16].map(zoomStep), [3, 0.6, 0.08, 0.05, 0.05]));
test("Меркатор на 84°, zoom 14", () => {
  const leg = arc([-0.2343865663, 84], [0.2343865663, 84]);
  const project = (ll) => {
    const { x, y } = MercatorCoordinate.fromLngLat(ll);
    return { x: x * 512 * 2 ** 14, y: y * 512 * 2 ** 14 };
  };
  const ref = sample(leg, project, leg.degrees / 8192);
  const baseline = sample(leg, project, zoomStep(14));
  const adaptive = sample(leg, project, 10, 0.5);
  assert.equal(baseline.length, 2);
  assert.ok(Math.abs(errors(baseline, ref, () => true).max - 11.11) < 0.01);
  assert.ok(errors(adaptive, ref, () => true).max < 0.5);
  assert.equal(errors(adaptive, ref, () => false).max, null);
});
