// Fabrique data/regions.json (contours simplifiés des pays et de leurs régions, noms en français).
// Source : Natural Earth 1:10m « admin_1_states_provinces » (domaine public).
//   curl -LO https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_1_states_provinces.geojson
//   npm install mapshaper
//   node outils/regions.mjs ne_10m_admin_1_states_provinces.geojson data/regions.json
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const mapshaper = createRequire(process.cwd() + '/')('mapshaper');

const [src, out] = process.argv.slice(2);
const pays = new Intl.DisplayNames(['fr'], { type: 'region' });

// Pays dont Natural Earth décrit les départements ou provinces : on les regroupe par région.
const GROUPES = new Set(['FR', 'IT', 'ES', 'BE', 'PT', 'GB', 'SI', 'LV']);
const EUROPE = new Set('AD AT BE CH CZ DE DK ES FI GB GR HR HU IE IT LI LU MC NL NO PL PT SE SI SK SM'.split(' '));
const FR = {
  "Provence-Alpes-Côte-d'Azur": "Provence-Alpes-Côte d'Azur", 'Réunion': 'La Réunion',
  "Valle d'Aosta": "Vallée d'Aoste", Piemonte: 'Piémont', Lombardia: 'Lombardie', 'Trentino-Alto Adige': 'Trentin-Haut-Adige', Liguria: 'Ligurie',
  'Emilia-Romagna': 'Émilie-Romagne', Marche: 'Marches', Veneto: 'Vénétie', 'Friuli-Venezia Giulia': 'Frioul-Vénétie Julienne', Abruzzo: 'Abruzzes',
  Apulia: 'Pouilles', Basilicata: 'Basilicate', Calabria: 'Calabre', Campania: 'Campanie', Lazio: 'Latium', Toscana: 'Toscane', Sicily: 'Sicile',
  Sardegna: 'Sardaigne', Umbria: 'Ombrie',
  'Foral de Navarra': 'Navarre', 'País Vasco': 'Pays basque', 'Aragón': 'Aragon', 'Cataluña': 'Catalogne', Extremadura: 'Estrémadure', 'Andalucía': 'Andalousie',
  Galicia: 'Galice', 'Castilla y León': 'Castille-et-León', Valenciana: 'Communauté valencienne', Murcia: 'Murcie', Asturias: 'Asturies', Cantabria: 'Cantabrie',
  'Canary Is.': 'Îles Canaries', 'Islas Baleares': 'Îles Baléares', 'Castilla-La Mancha': 'Castille-La Manche',
  Flemish: 'Flandre', Walloon: 'Wallonie', 'Capital Region': 'Bruxelles-Capitale', Lisbon: 'Lisbonne', 'Norte, Centro': 'Centro',
  England: 'Angleterre', Scotland: 'Écosse', Wales: 'Pays de Galles', 'Northern Ireland': 'Irlande du Nord',
};
const propre = n => {
  n = n.replace(/^(canton|voïvodie|province|comté|région|préfecture|oblast|district|gouvernorat|municipalité|département|État)s? (de la |de l['’]|du |des |de |d['’])/i, '').replace(/^d['’]/, '');
  return n[0].toUpperCase() + n.slice(1);
};

const g = JSON.parse(readFileSync(src, 'utf8'));
for (const f of g.features) {
  const p = f.properties, c = /^[A-Z]{2}$/.test(p.iso_a2) ? p.iso_a2 : '';
  let r = p.name_fr || p.name || '';
  if (c === 'GB') r = p.geonunit; else if (GROUPES.has(c) && p.region) r = p.region;
  f.properties = { c: c ? pays.of(c) : p.admin, r: r ? FR[r] || propre(r) : p.admin, m: c === 'FR' ? 500 : EUROPE.has(c) ? 1500 : 10000 };
}
const res = await mapshaper.applyCommands(
  // Précision des limites : fine en France, moyenne en Europe, grossière ailleurs, pour garder un fichier léger.
  '-i in.json -dissolve c,r copy-fields=m -simplify visvalingam weighted variable interval=m keep-shapes -o out.json format=topojson quantization=100000',
  { 'in.json': JSON.stringify(g) });
const t = JSON.parse(res['out.json']), o = Object.values(t.objects)[0];
writeFileSync(out, JSON.stringify({
  transform: t.transform, arcs: t.arcs,
  regions: o.geometries.filter(x => x.type).map(x => [x.properties.c, x.properties.r, x.type === 'Polygon' ? [x.arcs] : x.arcs]),
}));
