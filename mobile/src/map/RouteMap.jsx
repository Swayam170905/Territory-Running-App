import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './map.css';
import { decodeRoute } from '../runs/format.js';
import { mapColor } from './hexes.js';
import { TILE_CONFIG, TILE_OPTIONS } from './tiles.js';

// Recorded route on map tiles. Each server segment is its own line,
// so pauses and signal gaps are never joined. Renders nothing without a route.
export function RouteMap({ encodedSegments }) {
  const box = useRef(null), segments = decodeRoute(encodedSegments), usable = segments.length > 0;
  useEffect(() => {
    if (!usable || !box.current) return;
    const map = L.map(box.current, { zoomControl: false, attributionControl: true, maxZoom: 19 });
    L.tileLayer(TILE_CONFIG.url, { ...TILE_OPTIONS, attribution: TILE_CONFIG.attribution }).addTo(map);
    const route = mapColor('route');
    const group = L.featureGroup(segments.map(s => s.length > 1
      ? L.polyline(s.map(([lng, lat]) => [lat, lng]), { color: route, weight: 5, opacity: .95, lineJoin: 'round' })
      : L.circleMarker([s[0][1], s[0][0]], { radius: 5, color: route, fillOpacity: 1 }))).addTo(map);
    map.fitBounds(group.getBounds(), { padding: [24, 24], maxZoom: 18 });
    return () => map.remove();
  }, [usable, JSON.stringify(encodedSegments)]);
  return usable ? <div className="route-map" ref={box} role="img" aria-label="Map of your recorded route"/> : null;
}
