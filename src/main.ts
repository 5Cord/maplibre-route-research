import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { setWorkerUrl } from "maplibre-gl";
setWorkerUrl(workerUrl);
import {
  Map as Globe,
  NavigationControl,
  LngLat,
  type GeoJSONSource,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import "./style.css";
import { feature } from "topojson-client";
import world from "world-atlas/land-50m.json";
import type { Topology, GeometryCollection } from "topojson-specification";
import {
  arc,
  sample,
  errors,
  zoomStep,
  type LL,
  type Point,
  type Vertex,
} from "./geometry";
import { renderer } from "./gpu";
const el = (id: string) => document.getElementById(id) as HTMLInputElement;
const set = (id: string, s: string) => (el(id).textContent = s);
const inputs = ["ax", "ay", "bx", "by"].map(el);
for (const field of inputs) {
  field.type = "number";
  field.step = "any";
}
const scene = el("scene") as unknown as HTMLSelectElement,
  method = el("method"),
  mode = el("mode"),
  value = el("value");
const overlay = document.querySelector<HTMLCanvasElement>("#overlay")!,
  gpu = document.querySelector<HTMLCanvasElement>("#gpu")!;
const ctx = overlay.getContext("2d")!,
  drawGL = renderer(gpu);
if (!drawGL)
  document.querySelector<HTMLOptionElement>("[value=gl]")!.disabled = true;
const cases: [LL, LL, LL, number][] = [
  [[-55, 60], [20, 65], [-18, 64], 2.65],
  [[-45, 84], [45, 84], [0, 83], 3.1],
  [[0, -90], [0, 90], [0, 0], 0.9],
  [[-65, 86], [65, 88], [0, 84], 2.35],
  [[160, 68], [-155, 72], [180, 70], 3],
  [[-0.2343865663, 84], [0.2343865663, 84], [0, 84], 14],
];
const data = world as unknown as Topology<{ land: GeometryCollection }>;
const land = feature(data, data.objects.land);
const countries: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [],
};
for (const { geometry } of land.features) {
  if (geometry.type !== "MultiPolygon") continue;
  for (const coordinates of geometry.coordinates) {
    countries.features.push({
      type: "Feature",
      properties: {},
      geometry: {
        type: "Polygon",
        coordinates: coordinates.map((r) => r.slice().reverse()),
      },
    });
  }
}
const grid: LL[][] = [];
for (let i = -180; i < 180; i += 15)
  grid.push([
    [i, -85],
    [i, 85],
  ]);
for (let y = -80; y <= 80; y += 10)
  grid.push(Array.from({ length: 73 }, (_, j) => [j * 5 - 180, y]));
const multi = (coordinates: LL[][]): GeoJSON.MultiLineString => ({
  type: "MultiLineString",
  coordinates,
});
window.addEventListener("error", (e) => set("note", e.message));
const map = new Globe({
  container: "map",
  attributionControl: false,
  renderWorldCopies: false,
  center: cases[0][2],
  zoom: cases[0][3],
  maxZoom: 18,
  style: {
    version: 8,
    projection: { type: "globe" },
    sources: {
      land: { type: "geojson", data: countries, tolerance: 0.15, maxzoom: 0 },
      grid: { type: "geojson", data: multi(grid) },
      route: { type: "geojson", data: multi([]) },
    },
    layers: [
      {
        id: "sea",
        type: "background",
        paint: { "background-color": "#0e2943" },
      },
      {
        id: "land",
        type: "fill",
        source: "land",
        paint: { "fill-color": "#264a62" },
      },
      {
        id: "coast",
        type: "line",
        source: "land",
        paint: { "line-color": "#557a90", "line-width": 0.85 },
      },
      {
        id: "grid",
        type: "line",
        source: "grid",
        paint: {
          "line-color": "#80afc8",
          "line-opacity": 0.26,
          "line-width": 0.8,
        },
      },
      {
        id: "route",
        type: "line",
        source: "route",
        paint: { "line-color": "#ffb34e", "line-width": 3.2 },
      },
    ],
  },
});
map.addControl(new NavigationControl({ visualizePitch: true }));
map.on("error", (e) => set("note", e.error.message));
const presets: Record<string, [string, number, number, number]> = {
  km: ["Максимальный шаг, км", 50, 1, 20000],
  deg: ["Максимальный шаг, °", 2, 0.01, 180],
  adaptive: ["Допуск, CSS px", 0.5, 0.01, 100],
};
function parameter() {
  const p = presets[method.value];
  el("parameter").hidden = !p;
  if (p) {
    set("unit", p[0]);
    value.value = String(p[1]);
    value.min = String(p[2]);
    value.max = String(p[3]);
    value.step = "any";
  }
}
function scenario() {
  const selected = cases[scene.selectedIndex];
  if (!selected) return;
  const [a, b, center, zoom] = selected;
  inputs.forEach((f, i) => (f.value = String([...a, ...b][i])));
  method.value = scene.selectedIndex === 5 ? "zoom" : "raw";
  mode.value = scene.selectedIndex === 5 ? "canvas" : "native";
  parameter();
  map.jumpTo({ center, zoom, pitch: 0, bearing: 0 });
}
let ready = false,
  frame = 0,
  lastSource = "",
  record: Record<string, unknown> = {};
function schedule() {
  if (!ready || frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    update();
  });
}
function paint(
  paths: Point[][],
  color: string,
  width: number,
  dash: number[] = [],
) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dash);
  ctx.lineJoin = "round";
  ctx.beginPath();
  for (const path of paths)
    path.forEach(({ x, y }, i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
  ctx.setLineDash([]);
}
function update() {
  const w = overlay.clientWidth,
    h = overlay.clientHeight,
    dpr = devicePixelRatio;
  for (const c of [overlay, gpu])
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const zoom = map.getZoom(),
    center = map.getCenter();
  el("zoom").value = String(zoom);
  set("zoomVal", zoom.toFixed(2));
  set(
    "camera",
    center.lng.toFixed(3) +
      "°  " +
      center.lat.toFixed(3) +
      "°  /  " +
      (zoom <= 11 ? "Глобус" : zoom >= 12 ? "Меркатор" : "Переход"),
  );
  const [ax, ay, bx, by] = inputs.map((i) => i.valueAsNumber);
  const count = el("amount").valueAsNumber;
  const native = mode.value === "native",
    isGL = mode.value === "gl";
  gpu.hidden = !isGL;
  const source = map.getSource<GeoJSONSource>("route")!;
  const param = value.valueAsNumber;
  el("csv").disabled = true;
  try {
    if (
      ![ax, ay, bx, by].every(Number.isFinite) ||
      Math.max(Math.abs(ax), Math.abs(bx)) > 180 ||
      Math.max(Math.abs(ay), Math.abs(by)) > 90
    )
      throw Error("Введите долготу ±180° и широту ±90°");
    if (!Number.isInteger(count) || count < 1 || count > 1000)
      throw Error("Введите от 1 до 1000 маршрутов");
    if (
      presets[method.value] &&
      (!Number.isFinite(param) || !value.validity.valid)
    )
      throw Error("Допустимые значения от " + value.min + " до " + value.max);
    const step =
      method.value === "deg"
        ? param
        : method.value === "km"
          ? (param * 180) / (6371.0088 * Math.PI)
          : method.value === "zoom"
            ? zoomStep(zoom)
            : method.value === "adaptive"
              ? 10
              : 180;
    const tol = method.value === "adaptive" ? param : 0;
    const project = (ll: LL) => map.project(ll);
    const visible = (v: Vertex) =>
      Number.isFinite(v.p.x) &&
      Number.isFinite(v.p.y) &&
      !map._camera.transform.isLocationOccluded(new LngLat(...v.ll));
    const wrap = (x: number) => ((x + 540) % 360) - 180;
    const start = performance.now();
    const lines: Vertex[][] = [];
    let total = 0;
    for (let i = 0; i < count; i++) {
      const shift = (i * 360) / count;
      const a: LL = [wrap(ax + shift), ay],
        b: LL = [wrap(bx + shift), by];
      const leg = (x: LL, y: LL) => sample(arc(x, y), project, step, tol);
      let line: Vertex[];
      if (Math.abs(ay) === 90 && by === -ay) {
        const mid: LL = [a[0], 0];
        const first = leg(a, mid),
          second = leg(mid, b);
        first.forEach((v) => (v.t /= 2));
        second.forEach((v) => (v.t = 0.5 + v.t / 2));
        line = first.concat(second.slice(1));
      } else line = leg(a, b);
      total += line.length;
      if (total > 220000)
        throw Error(
          "Превышен лимит 220 000 вершин. Уменьшите число маршрутов или увеличьте шаг.",
        );
      lines.push(line);
    }
    const ms = performance.now() - start;
    const line = lines[0];
    const key = native
      ? JSON.stringify([
          ax,
          ay,
          bx,
          by,
          count,
          step,
          tol,
          ...(tol
            ? [
                zoom,
                center.lng,
                center.lat,
                map.getPitch(),
                map.getBearing(),
                w,
                h,
              ]
            : []),
        ])
      : "";
    if (key !== lastSource) {
      source.setData(multi(native ? lines.map((l) => l.map((v) => v.ll)) : []));
      lastSource = key;
    }
    const paths = (l: Vertex[]) => {
      const out: Point[][] = [];
      let current: Point[] = [];
      for (const v of l) {
        if (!visible(v)) {
          current = [];
          continue;
        }
        if (
          current.length &&
          zoom >= 11 &&
          Math.abs(v.p.x - current[current.length - 1].x) > 256 * 2 ** zoom
        )
          current = [];
        if (!current.length) out.push(current);
        current.push(v.p);
      }
      return out;
    };
    if (!native) {
      const all = lines.flatMap(paths);
      if (isGL) drawGL!(all);
      else paint(all, "#ffb34e", 3.2);
    }
    const a = line[0].ll,
      b = line[line.length - 1].ll;
    const meridian = Math.abs(ay) === 90 && by === -ay;
    const intervals = Math.max(8192, (line.length - 1) * 8);
    const ref = meridian
      ? Array.from({ length: intervals + 1 }, (_, i) => {
          const ll: LL = [a[0], ay + ((by - ay) * i) / intervals];
          return { ll, p: project(ll), t: i / intervals };
        })
      : sample(
          arc(a, b),
          project,
          Math.max(1e-12, arc(a, b).degrees / intervals),
        );
    const show = el("reference").checked;
    el("refKey").hidden = !show;
    if (show) paint(paths(ref), "#57f3d9", 2, [7, 5]);
    const inside = (v: Vertex) =>
      visible(v) && v.p.x >= 0 && v.p.y >= 0 && v.p.x < w && v.p.y < h;
    if (el("nodes").checked && line.length < 2500)
      for (const v of line) {
        if (!inside(v)) continue;
        ctx.beginPath();
        ctx.arc(v.p.x, v.p.y, 3, 0, Math.PI * 2);
        ctx.fillStyle = "#ffb34e";
        ctx.fill();
      }
    for (const v of [line[0], line[line.length - 1]]) {
      if (!inside(v)) continue;
      const { x, y } = v.p;
      ctx.fillStyle = "#0c1929";
      ctx.strokeStyle = "#ffb34e";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.font = "bold 15px system-ui";
      ctx.textAlign = "center";
      ctx.fillStyle = "white";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#0c1929";
      const label = v.t === 0 ? "A" : "B";
      ctx.strokeText(label, x, y - 14);
      ctx.fillText(label, x, y - 14);
    }
    const seam =
      zoom >= 11 &&
      line.some(
        (v, i) => i && Math.abs(v.p.x - line[i - 1].p.x) > 256 * 2 ** zoom,
      );
    const stats =
      native || seam || line.some((v) => !visible(v))
        ? null
        : errors(line, ref, inside);
    const fmt = (n: number | null | undefined) =>
      n == null ? "—" : n.toFixed(3) + " px";
    set("max", fmt(stats?.max));
    set("rms", fmt(stats?.rms));
    set("vertices", String(line.length));
    set("time", ms.toFixed(2) + " мс");
    set(
      "info",
      native
        ? "GeoJSON · Для численного сравнения выберите Canvas 2D или WebGL 2. Внутренние вершины MapLibre не измеряются."
        : "Отклонение A–B до растеризации · " +
            (stats?.count ?? 0) +
            " видимых отсчётов · Всего вершин " +
            total,
    );
    set(
      "note",
      seam
        ? "Шов карты. Для измерения вернитесь к глобусу."
        : !native && !stats?.count
          ? "Для оценки поместите маршрут на видимую сторону глобуса."
          : "",
    );
    record = {
      utc: new Date().toISOString(),
      maplibre: "6.15.0",
      scenario: scene.selectedIndex,
      ax,
      ay,
      bx,
      by,
      method: method.value,
      mode: mode.value,
      step_deg: step,
      tolerance_px: tol,
      zoom,
      center_lon: center.lng,
      center_lat: center.lat,
      pitch: map.getPitch(),
      bearing: map.getBearing(),
      w,
      h,
      dpr,
      routes: count,
      vertices_ab: line.length,
      vertices_total: total,
      build_ms: ms,
      reference_samples: ref.length,
      visible_samples: stats?.count,
      max_css_px: stats?.max,
      rmse_css_px: stats?.rms,
    };
    el("csv").disabled = false;
  } catch (e) {
    set("note", (e as Error).message);
    gpu.hidden = true;
    if (lastSource) {
      source.setData(multi([]));
      lastSource = "";
    }
    for (const id of ["max", "rms", "vertices", "time"]) set(id, "—");
    set("info", "Исправьте параметры для расчёта.");
  }
}
scene.onchange = () => {
  scenario();
  schedule();
};
method.onchange = () => {
  parameter();
  schedule();
};
for (const input of inputs)
  input.oninput = () => {
    scene.selectedIndex = 6;
    schedule();
  };
for (const id of ["amount", "nodes", "reference", "mode", "value"])
  el(id).oninput = schedule;
el("grid").onchange = () =>
  map.setLayoutProperty(
    "grid",
    "visibility",
    el("grid").checked ? "visible" : "none",
  );
el("zoom").oninput = () => map.setZoom(+el("zoom").value);
el("reset").onclick = () => {
  scene.selectedIndex = 0;
  el("amount").value = "1";
  for (const id of ["nodes", "reference", "grid"]) el(id).checked = true;
  map.setLayoutProperty("grid", "visibility", "visible");
  scenario();
  schedule();
};
el("csv").onclick = () => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob(
      [
        Object.keys(record).join(",") +
          "\r\n" +
          Object.values(record).join(",") +
          "\r\n",
      ],
      { type: "text/csv" },
    ),
  );
  link.download = "nir-" + Date.now() + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
scenario();
map.on("load", () => {
  ready = true;
  schedule();
});
map.on("move", schedule);
map.on("resize", schedule);
map.on("moveend", schedule);
