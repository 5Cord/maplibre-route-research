export type LL = [number, number];
export type Point = { x: number; y: number };
export type Vertex = { ll: LL; p: Point; t: number };
const rad = Math.PI / 180;
function vec([lon, lat]: LL) {
  const c = Math.cos(lat * rad);
  return [
    c * Math.cos(lon * rad),
    c * Math.sin(lon * rad),
    Math.sin(lat * rad),
  ];
}
export function arc(a: LL, b: LL) {
  const u = vec(a),
    v = vec(b);
  const angle = Math.atan2(
    Math.hypot(
      ...u.map(
        (_, i) =>
          u[(i + 1) % 3] * v[(i + 2) % 3] - v[(i + 1) % 3] * u[(i + 2) % 3],
      ),
    ),
    u.reduce((s, x, i) => s + x * v[i], 0),
  );
  if (Math.PI - angle < 1e-10)
    throw Error("Для антиподов укажите промежуточную точку");
  function at(t: number): LL {
    if (t === 0 || angle < 1e-14) return a;
    if (t === 1) return b;
    const [x, y, z] = u.map(
      (n, i) => n * Math.sin((1 - t) * angle) + v[i] * Math.sin(t * angle),
    );
    return [Math.atan2(y, x) / rad, Math.atan2(z, Math.hypot(x, y)) / rad];
  }
  return { degrees: angle / rad, at };
}
export function distance(q: Point, a: Point, b: Point) {
  const x = b.x - a.x,
    y = b.y - a.y;
  const k = Math.max(
    0,
    Math.min(1, ((q.x - a.x) * x + (q.y - a.y) * y) / (x * x + y * y || 1)),
  );
  return Math.hypot(q.x - a.x - k * x, q.y - a.y - k * y);
}
export function zoomStep(z: number) {
  return [3, 3, 3, 1, 0.6, 0.35, 0.2, 0.12, 0.08, 0.05][
    Math.max(0, Math.min(9, Math.floor(z)))
  ];
}
export function sample(
  curve: ReturnType<typeof arc>,
  project: (ll: LL) => Point,
  step: number,
  tol = 0,
) {
  const point = (t: number): Vertex => {
    const ll = curve.at(t);
    return { t, ll, p: project(ll) };
  };
  const n = Math.max(1, Math.ceil(curve.degrees / step));
  const out = [point(0)];
  function split(a: Vertex, b: Vertex, depth: number) {
    if (tol > 0 && depth < 13) {
      const mid = point((a.t + b.t) / 2);
      if (
        [mid, point((3 * a.t + b.t) / 4), point((a.t + 3 * b.t) / 4)].some(
          (q) => distance(q.p, a.p, b.p) > tol,
        )
      ) {
        split(a, mid, depth + 1);
        split(mid, b, depth + 1);
        return;
      }
    }
    out.push(b);
  }
  for (let i = 1; i <= n; i++) split(out[out.length - 1], point(i / n), 0);
  return out;
}
// Compare corresponding intervals, avoiding matches to a different leg.
export function errors(
  line: Vertex[],
  ref: Vertex[],
  visible: (v: Vertex) => boolean,
) {
  let max = 0,
    sum = 0,
    count = 0,
    j = 1;
  for (const q of ref) {
    while (j < line.length - 1 && line[j].t < q.t) j++;
    const a = line[j - 1],
      b = line[j];
    if (!visible(q) || ![a.p.x, a.p.y, b.p.x, b.p.y].every(Number.isFinite))
      continue;
    const d = distance(q.p, a.p, b.p);
    max = Math.max(max, d);
    sum += d * d;
    count++;
  }
  return {
    max: count ? max : null,
    rms: count ? Math.sqrt(sum / count) : null,
    count,
  };
}
