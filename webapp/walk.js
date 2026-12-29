// Walking distance along the paths in paths.js, worked out on the device so no location is ever sent anywhere.
// WALK.from(lat, lon) returns a function giving meters to any other point. Where no path is known it uses the straight line.
const WALK = (() => {
  const MY = 111195, MX = MY * Math.cos(38.99 * Math.PI / 180), CELL = 100, REACH = 150; // meters
  const X = [], Y = [], A = [], B = [], LEN = [], near = [], grid = new Map(), snaps = new Map();
  let la = 0, lo = 0, a = 0;
  const key = (i, j) => i * 100000 + j;
  for (let i = 0; i < PATHS.points.length; i += 2) { la += PATHS.points[i]; lo += PATHS.points[i + 1]; X.push(lo / 1e5 * MX); Y.push(la / 1e5 * MY); near.push([]); }
  const x0 = X.reduce((m, v) => Math.min(m, v)), y0 = Y.reduce((m, v) => Math.min(m, v)), col = x => Math.floor((x - x0) / CELL), row = y => Math.floor((y - y0) / CELL);
  for (let i = 0; i < PATHS.links.length; i += 2) {
    a += PATHS.links[i]; const b = a + PATHS.links[i + 1], e = A.length;
    A.push(a); B.push(b); LEN.push(Math.hypot(X[a] - X[b], Y[a] - Y[b])); near[a].push(e); near[b].push(e);
    for (let c = Math.min(col(X[a]), col(X[b])); c <= Math.max(col(X[a]), col(X[b])); c++)
      for (let r = Math.min(row(Y[a]), row(Y[b])); r <= Math.max(row(Y[a]), row(Y[b])); r++) { const k = key(c, r); grid.has(k) ? grid.get(k).push(e) : grid.set(k, [e]); }
  }
  // The path nearest to a point. Allowing paths on other sides of a building made walks 1 to 3 minutes too short against two other routers.
  function snap(x, y) {
    const id = x + "," + y; if (snaps.has(id)) return snaps.get(id);
    const found = new Map();
    for (let c = col(x - REACH); c <= col(x + REACH); c++) for (let r = row(y - REACH); r <= row(y + REACH); r++)
      for (const e of grid.get(key(c, r)) || []) if (!found.has(e)) {
        const dx = X[B[e]] - X[A[e]], dy = Y[B[e]] - Y[A[e]], t = LEN[e] ? Math.max(0, Math.min(1, ((x - X[A[e]]) * dx + (y - Y[A[e]]) * dy) / LEN[e] ** 2)) : 0;
        found.set(e, { e, along: t * LEN[e], off: Math.hypot(x - X[A[e]] - t * dx, y - Y[A[e]] - t * dy) });
      }
    let all = [...found.values()]; const closest = Math.min(...all.map(s => s.off));
    all = closest > REACH ? [] : all.filter(s => s.off <= closest + 1);
    snaps.set(id, all); return all;
  }
  function from(lat, lon) {
    const x = lon * MX, y = lat * MY, start = snap(x, y), D = new Float64Array(X.length).fill(Infinity), heap = [];
    const push = (d, n) => { let i = heap.length; heap.push([d, n]); while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= d) break; heap[i] = heap[p]; i = p; } heap[i] = [d, n]; };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= last[0]) break; heap[i] = heap[c]; i = c; } heap[i] = last; } return top; };
    const reach = (d, n) => { if (d < D[n]) { D[n] = d; push(d, n); } };
    for (const s of start) { reach(s.off + s.along, A[s.e]); reach(s.off + LEN[s.e] - s.along, B[s.e]); }
    while (heap.length) { const [d, n] = pop(); if (d > D[n]) continue; for (const e of near[n]) reach(d + LEN[e], A[e] === n ? B[e] : A[e]); }
    return (lat2, lon2) => {
      const x2 = lon2 * MX, y2 = lat2 * MY, straight = Math.hypot(x2 - x, y2 - y); let best = Infinity;
      if (straight < 30) return straight;
      for (const s of snap(x2, y2)) {
        best = Math.min(best, s.off + D[A[s.e]] + s.along, s.off + D[B[s.e]] + LEN[s.e] - s.along);
        for (const o of start) if (o.e === s.e) best = Math.min(best, s.off + o.off + Math.abs(s.along - o.along));
      }
      return best < Infinity ? Math.max(best, straight) : straight;
    };
  }
  return { from };
})();
if (typeof module !== "undefined") module.exports = WALK;
