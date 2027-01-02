// Flèches du sens de parcours, réparties à l'écran (en pixels) : leur nombre reste lisible à tous les niveaux de zoom.

const GAP = 80, REACH = 8;           // une flèche tous les 80 px, orientée d'après 8 px de tracé de part et d'autre
const NEAR = 9, SIDE = 11;           // à moins de 9 px d'un passage en sens inverse, la flèche se range à droite du trait
const CLASH = 20;                    // deux passages dans le même sens : une seule flèche

/**
 * xy : tracé en pixels [[x, y]], dans le sens roulé ; box : partie visible { x0, y0, x1, y1 }.
 * focus (facultatif) : endroit du tracé, de 0 à 1, qui a toujours sa flèche, comme le milieu d'une partie courte.
 * Renvoie [{ x, y, ux, uy }] : position et direction (vecteur unité) de chaque flèche.
 */
export function arrowsOn(xy, box, focus = null) {
  const s = [0]; for (let i = 1; i < xy.length; i++) s.push(s[i - 1] + Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]));
  const end = s[s.length - 1], out = []; if (!(end > 2 * REACH)) return out;
  const at = d => {
    let a = 0, b = s.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (s[m] <= d) a = m; else b = m; }
    const f = Math.max(0, Math.min(1, (d - s[a]) / (s[b] - s[a] || 1)));
    return [xy[a][0] + (xy[b][0] - xy[a][0]) * f, xy[a][1] + (xy[b][1] - xy[a][1]) * f];
  };
  // Le tracé repasse-t-il ici dans l'autre sens ?
  const crossed = (x, y, ux, uy, d) => {
    for (let i = 1; i < xy.length; i++) {
      if (s[i] > d - 2 * NEAR && s[i - 1] < d + 2 * NEAR) continue;
      const [ax, ay] = xy[i - 1], dx = xy[i][0] - ax, dy = xy[i][1] - ay, l = s[i] - s[i - 1];
      if (!l || (dx * ux + dy * uy) / l > -0.5) continue;
      const f = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (l * l)));
      if (Math.hypot(ax + dx * f - x, ay + dy * f - y) < NEAR) return true;
    }
    return false;
  };
  const n = Math.max(1, Math.round(end / GAP)), F = focus == null ? null : focus * end;
  const places = Array.from({ length: n }, (_, k) => (k + 0.5) * end / n).filter(d => F == null || Math.abs(d - F) > GAP / 2);
  for (const d of F == null ? places : [F, ...places]) {
    let [x, y] = at(d);
    if (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1) continue;
    const p = at(Math.max(0, d - REACH)), q = at(Math.min(end, d + REACH)), l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l < REACH) continue;                                  // demi-tour serré : la direction ne voudrait rien dire
    const ux = (q[0] - p[0]) / l, uy = (q[1] - p[1]) / l;
    if (crossed(x, y, ux, uy, d)) { x -= uy * SIDE; y += ux * SIDE; }
    if (out.some(o => Math.hypot(o.x - x, o.y - y) < CLASH && o.ux * ux + o.uy * uy > 0.5)) continue;
    out.push({ x, y, ux, uy });
  }
  return out;
}
