/**
 * Building thumbnails: NYC 2024 orthoimagery (NYC OTI, CC BY 4.0) with the building's footprint outlined.
 * Rendered on first request, stored in Blob `images/aerial/v1/{bin}.jpg`, then served from Blob / the CDN.
 * Footprint polygons come from Socrata BUILDING footprints (5zhs-2jue) one BIN at a time — the bulk load
 * skips geometry, which is too heavy to export for 1M+ buildings.
 */
import sharp from 'sharp';

export const ORTHO_TILE_URL =
  'https://tiles.arcgis.com/tiles/yG5s3afENB5iO9fj/arcgis/rest/services/NYC_Orthos_2024/MapServer/tile';
const FOOTPRINT_URL = 'https://data.cityofnewyork.us/resource/5zhs-2jue.json';
export const IMAGE_WIDTH = 800;
export const IMAGE_HEIGHT = 500;
const TILE = 256;
const MIN_ZOOM = 16;
const MAX_ZOOM = 20;
/** Share of the frame the footprint may occupy, so neighbouring context stays visible. */
const FILL = 0.55;
const OUTLINE = '#E09F1F';

type Ring = Array<[number, number]>; // [lng, lat]
type Fetcher = typeof fetch;

/** Web Mercator pixel coordinates at zoom 0 (multiply by 2^z for zoom z). */
export function project([lng, lat]: [number, number]): [number, number] {
  const s = Math.sin((lat * Math.PI) / 180);
  return [((lng + 180) / 360) * TILE, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * TILE];
}

export interface View {
  zoom: number;
  /** Global pixel coordinates (at `zoom`) of the frame's top-left corner. */
  left: number;
  top: number;
}

/** Largest zoom at which the footprint fits FILL of the frame, centred on its bounding box (or on a point). */
export function planView(rings: Ring[], point?: [number, number]): View | null {
  const pts = rings.flat().map(project);
  if (!pts.length && !point) return null;
  let zoom = 19;
  let cx: number;
  let cy: number;
  if (pts.length) {
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    zoom = MIN_ZOOM;
    for (let z = MAX_ZOOM; z >= MIN_ZOOM; z--) {
      const k = 2 ** z;
      if ((maxX - minX) * k <= IMAGE_WIDTH * FILL && (maxY - minY) * k <= IMAGE_HEIGHT * FILL) {
        zoom = z;
        break;
      }
    }
    [cx, cy] = [(minX + maxX) / 2, (minY + maxY) / 2];
  } else {
    [cx, cy] = project(point!);
  }
  const k = 2 ** zoom;
  return { zoom, left: Math.round(cx * k - IMAGE_WIDTH / 2), top: Math.round(cy * k - IMAGE_HEIGHT / 2) };
}

export function tilesFor(v: View): { x0: number; y0: number; cols: number; rows: number } {
  const x0 = Math.floor(v.left / TILE);
  const y0 = Math.floor(v.top / TILE);
  return {
    x0,
    y0,
    cols: Math.floor((v.left + IMAGE_WIDTH - 1) / TILE) - x0 + 1,
    rows: Math.floor((v.top + IMAGE_HEIGHT - 1) / TILE) - y0 + 1,
  };
}

/** SVG overlay: the footprint outline (dark halo + accent stroke), or a marker when only a point is known. */
export function overlaySvg(rings: Ring[], v: View, point?: [number, number]): string {
  const k = 2 ** v.zoom;
  const toFrame = (c: [number, number]) => {
    const [x, y] = project(c);
    return `${(x * k - v.left).toFixed(1)},${(y * k - v.top).toFixed(1)}`;
  };
  let shapes = '';
  if (rings.length) {
    const d = rings.map((r) => `M${r.map(toFrame).join('L')}Z`).join('');
    shapes =
      `<path d="${d}" fill="${OUTLINE}" fill-opacity="0.16" fill-rule="evenodd" stroke="#0B1726" stroke-opacity="0.55" stroke-width="8" stroke-linejoin="round"/>` +
      `<path d="${d}" fill="none" stroke="${OUTLINE}" stroke-width="4" stroke-linejoin="round"/>`;
  } else if (point) {
    const [x, y] = toFrame(point).split(',');
    shapes = `<circle cx="${x}" cy="${y}" r="13" fill="${OUTLINE}" stroke="#0B1726" stroke-opacity="0.6" stroke-width="5"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${IMAGE_WIDTH}" height="${IMAGE_HEIGHT}">${shapes}</svg>`;
}

/** Outer and inner rings of the BIN's footprint (empty when Socrata has none). */
export async function fetchFootprint(bin: string, fetcher: Fetcher = fetch, appToken?: string): Promise<Ring[]> {
  const url = `${FOOTPRINT_URL}?$select=the_geom&bin=${encodeURIComponent(bin)}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetcher(url, {
      headers: appToken ? { 'X-App-Token': appToken } : {},
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) {
      const rows = (await res.json()) as Array<{ the_geom?: { type: string; coordinates: unknown } }>;
      return rows.flatMap((r) => {
        const g = r.the_geom;
        if (!g) return [];
        const polys = (g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates]) as Ring[][];
        return polys.flat();
      });
    }
    if (res.status < 500 && res.status !== 429) throw new Error(`footprint lookup → ${res.status}`);
    await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
  }
  throw new Error('footprint lookup failed after retries');
}

async function fetchTile(z: number, x: number, y: number, fetcher: Fetcher): Promise<Buffer | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetcher(`${ORTHO_TILE_URL}/${z}/${y}/${x}`, { signal: AbortSignal.timeout(10_000) });
      if (res.ok) return Buffer.from(await res.arrayBuffer());
      if (res.status === 404) return null;
    } catch {
      /* retry */
    }
  }
  return null;
}

/** JPEG thumbnail for the BIN, or null when neither a footprint nor a point is known. */
export async function renderAerial(
  bin: string,
  geo: { lat: number; lng: number } | undefined,
  opts: { fetcher?: Fetcher; socrataAppToken?: string } = {},
): Promise<Buffer | null> {
  const fetcher = opts.fetcher ?? fetch;
  const rings = await fetchFootprint(bin, fetcher, opts.socrataAppToken);
  const point: [number, number] | undefined = geo ? [geo.lng, geo.lat] : undefined;
  const view = planView(rings, point);
  if (!view) return null;

  const t = tilesFor(view);
  const jobs: Array<Promise<{ input: Buffer; left: number; top: number } | null>> = [];
  for (let r = 0; r < t.rows; r++) {
    for (let c = 0; c < t.cols; c++) {
      jobs.push(
        fetchTile(view.zoom, t.x0 + c, t.y0 + r, fetcher).then((input) =>
          input ? { input, left: c * TILE, top: r * TILE } : null,
        ),
      );
    }
  }
  const tiles = (await Promise.all(jobs)).filter((j): j is { input: Buffer; left: number; top: number } => j !== null);
  if (!tiles.length) return null;

  const mosaic = await sharp({
    create: { width: t.cols * TILE, height: t.rows * TILE, channels: 3, background: '#1B2633' },
  })
    .composite(tiles)
    .png()
    .toBuffer();
  const frame = await sharp(mosaic)
    .extract({ left: view.left - t.x0 * TILE, top: view.top - t.y0 * TILE, width: IMAGE_WIDTH, height: IMAGE_HEIGHT })
    .toBuffer();
  return sharp(frame)
    .composite([{ input: Buffer.from(overlaySvg(rings, view, point)) }])
    .jpeg({ quality: 78, mozjpeg: true })
    .toBuffer();
}
