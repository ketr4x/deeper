import { useEffect, useState } from 'react';
import { ChevronRight, Crosshair } from 'lucide-react';
import {
  cellWidth,
  fixed,
  relative,
  type Area,
  type Discovery,
  type Point,
  type View,
} from '@deeper/shared';
import { hubs } from './hubs';
import type { Engine } from './engine';

type Filter = 'islands' | keyof Discovery;
const filters = { islands: 'Islands', active: 'Active', popular: 'Popular', recent: 'Recent' };
const descriptions = {
  islands: 'Visit a landmark or find player art in the other tabs.',
  active: 'Most pixels painted in the last 15 minutes.',
  popular: 'Most contributing artists, then most painted pixels.',
  recent: 'The latest paint from across all layers.',
};
type Destination = {
  view: View;
  name: string;
  detail: string;
  draw: (canvas: HTMLCanvasElement) => void;
};

function areaView({ center: { x, y, z } }: Area): View {
  const size = cellWidth(z);
  return { x: BigInt(x) * size + size / 2n, y: BigInt(y) * size + size / 2n, zoom: 2 ** z };
}

function drawPreview(canvas: HTMLCanvasElement, area: Area) {
  const c = canvas.getContext('2d')!;
  c.clearRect(0, 0, canvas.width, canvas.height);
  const points = area.preview.map(([slot, color]) => ({ x: slot % 32, y: slot >> 5, color }));
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const left = Math.min(...xs),
    top = Math.min(...ys);
  const width = Math.max(...xs) - left + 1,
    height = Math.max(...ys) - top + 1;
  const scale = Math.min(10, Math.floor(Math.min(canvas.width / width, canvas.height / height)));
  for (const { x, y, color } of points) {
    c.fillStyle = color;
    c.fillRect(
      Math.floor((canvas.width - width * scale) / 2) + (x - left) * scale,
      Math.floor((canvas.height - height * scale) / 2) + (y - top) * scale,
      scale,
      scale,
    );
  }
}

function destination(area: Area, filter: keyof Discovery): Destination {
  const view = areaView(area);
  const x = Math.floor(relative(view.x)),
    y = Math.floor(relative(view.y));
  const minutes = Math.max(0, Math.floor((Date.now() - (area.updated ?? 0)) / 60000));
  const age =
    minutes < 1
      ? 'Just now'
      : minutes < 60
        ? minutes + 'm ago'
        : minutes < 1440
          ? Math.floor(minutes / 60) + 'h ago'
          : Math.floor(minutes / 1440) + 'd ago';
  const count = filter === 'active' ? area.active : area.preview.length;
  const artists = area.artists
    ? area.artists + (area.artists === 1 ? ' artist · ' : ' artists · ')
    : '';
  return {
    view,
    name: x + ', ' + y + ' · Layer ' + area.center.z,
    detail:
      (filter === 'popular' ? artists : age + ' · ') + count + (count === 1 ? ' pixel' : ' pixels'),
    draw: (canvas) => drawPreview(canvas, area),
  };
}

// Keep stacked layers individually clickable even on the narrowest map.
function separatePins(anchors: Point[]) {
  const pins: Point[] = [];
  for (const anchor of anchors) {
    const free = (p: Point) => pins.every((pin) => Math.hypot(pin.x - p.x, pin.y - p.y) >= 70);
    let point = anchor;
    if (!free(anchor)) {
      let best = Infinity;
      for (let x = 36; x <= 564; x += 8) {
        for (let y = 36; y <= 204; y += 8) {
          const distance = Math.hypot(x - anchor.x, y - anchor.y);
          if (distance < best && free({ x, y })) {
            point = { x, y };
            best = distance;
          }
        }
      }
    }
    pins.push(point);
  }
  return pins;
}
const position = ({ x, y }: Point) => ({ left: x / 6 + '%', top: y / 2.4 + '%' });

type Props = { engine: Engine; visit: (view: View) => void };

export function DiscoveryMap({ engine, visit }: Props) {
  const [filter, setFilter] = useState<Filter>('islands');
  const [data, setData] = useState<Discovery>();
  const [offline, setOffline] = useState(false);
  const [highlight, setHighlight] = useState<number>();
  useEffect(() => {
    let closed = false;
    async function refresh() {
      try {
        const response = await fetch('/api/discovery', { signal: AbortSignal.timeout(8000) });
        if (!response.ok) throw new Error();
        const result = await response.json();
        if (!closed) {
          setData(result);
          setOffline(false);
        }
      } catch {
        if (!closed) setOffline(true);
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 15000);
    return () => {
      closed = true;
      clearInterval(timer);
    };
  }, []);

  const places: Destination[] =
    filter === 'islands'
      ? hubs.map((hub) => ({
          name: hub.name,
          detail: hub.x + ', ' + hub.y,
          view: { x: fixed(hub.x), y: fixed(hub.y), zoom: 1 },
          draw: (canvas) => engine.previewHub(canvas, hub),
        }))
      : (data?.[filter] ?? []).map((area) => destination(area, filter));

  // The overview uses base-cell coordinates. Travel always uses the exact view.
  const here = engine.currentView();
  const points = [...places.map((p) => p.view), here];
  const xs = points.map((p) => relative(p.x)),
    ys = points.map((p) => relative(p.y));
  const left = Math.min(-185, ...xs),
    right = Math.max(325, ...xs);
  const top = Math.min(-70, ...ys),
    bottom = Math.max(110, ...ys);
  const center = { x: (left + right) / 2, y: (top + bottom) / 2 };
  const scale = Math.min(532 / (right - left), 164 / (bottom - top));
  const project = (v: View) => ({
    x: 300 + (relative(v.x) - center.x) * scale,
    y: 120 + (relative(v.y) - center.y) * scale,
  });
  const anchors = places.map((place) => project(place.view));
  const pins = separatePins(anchors);
  return (
    <>
      <h2 id="heading">Discovery map</h2>
      <div className="map-filters" role="group" aria-label="Map categories">
        {(Object.keys(filters) as Filter[]).map((id) => (
          <button
            key={id}
            aria-pressed={filter === id}
            onClick={() => {
              setFilter(id);
              setHighlight(undefined);
            }}
          >
            {filters[id]}
            {id === 'active' && !!data?.active.length && <i aria-hidden="true" />}
          </button>
        ))}
      </div>
      <div className="overview">
        <canvas
          width={600}
          height={240}
          aria-hidden="true"
          ref={(canvas) => {
            if (canvas) engine.overview(canvas, center, scale);
          }}
        />
        <svg className="leaders" viewBox="0 0 600 240" aria-hidden="true">
          {pins.map((pin, i) => (
            <line key={i} x1={anchors[i]!.x} y1={anchors[i]!.y} x2={pin.x} y2={pin.y} />
          ))}
        </svg>
        <span className="you" style={position(project(here))} title="Your position">
          <Crosshair size={19} />
        </span>
        {places.map((place, i) => (
          <button
            key={i}
            style={position(pins[i]!)}
            className="pin"
            data-lit={highlight === i}
            aria-label={'Map pin ' + (i + 1) + ', ' + place.name}
            onMouseEnter={() => setHighlight(i)}
            onMouseLeave={() => setHighlight(undefined)}
            onClick={() => visit(place.view)}
          >
            {i + 1}
          </button>
        ))}
      </div>
      <p className="map-caption">{descriptions[filter]}</p>
      {filter !== 'islands' && offline && (
        <small role="alert">Map updates unavailable. Retrying…</small>
      )}
      {!places.length && !offline && (
        <p className="map-empty">
          {!data
            ? 'Finding artwork…'
            : filter === 'active'
              ? 'No fresh paint in the last 15 minutes. Try Popular or visit an island.'
              : 'No paint here yet. Visit an island and start a drawing.'}
        </p>
      )}
      <div className="hub-list">
        {places.map((place, i) => (
          <button
            key={filter + i}
            aria-label={'Visit ' + place.name}
            data-lit={highlight === i}
            onMouseEnter={() => setHighlight(i)}
            onMouseLeave={() => setHighlight(undefined)}
            onFocus={() => setHighlight(i)}
            onBlur={() => setHighlight(undefined)}
            onClick={() => visit(place.view)}
          >
            <span className="thumbnail">
              <canvas
                width={84}
                height={filter === 'islands' ? 62 : 64}
                aria-hidden="true"
                ref={(el) => {
                  if (el) place.draw(el);
                }}
              />
              <b>{i + 1}</b>
            </span>
            <span>
              {place.name}
              <small>{place.detail}</small>
            </span>
            <ChevronRight size={19} />
          </button>
        ))}
      </div>
    </>
  );
}
