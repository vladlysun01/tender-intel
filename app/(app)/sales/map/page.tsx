"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { supabase } from "@/lib/supabaseClient";
import { track } from "@/lib/track";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";

type MapLot = {
  id: string;
  title: string;
  selling_method: string | null;
  value_amount: number | null;
  currency: string | null;
  region: string | null;
  locality: string | null;
  lat: number;
  lng: number;
};

const METHOD_LABELS: Record<string, string> = {
  "smallPrivatization-dutch": "Мала приватизація",
  "landRental-english": "Оренда землі",
  "legacyBasicSell-english": "Продаж майна",
  "legacyRegulationsPropertyLease-english": "Оренда майна",
};

// Категорії лотів для легенди й кольорового кодування маркерів — за
// підрядком у selling_method, щоб охоплювати всі варіанти методу
// (dutch/english аукціон — це той самий тип активу, різний лише формат
// торгів) без жорсткого списку, який доведеться постійно оновлювати.
type CategoryKey = "sale" | "lease" | "land_rental" | "privatization" | "other";
const CATEGORIES: { key: CategoryKey; label: string; color: string; match: (m: string) => boolean }[] = [
  { key: "privatization", label: "Приватизація", color: "#8E44AD", match: (m) => /privatization/i.test(m) },
  { key: "land_rental", label: "Оренда землі", color: "#0E8FA6", match: (m) => /landrental/i.test(m) },
  { key: "lease", label: "Оренда майна", color: "#D98E04", match: (m) => /lease/i.test(m) },
  { key: "sale", label: "Продаж майна", color: GREEN, match: (m) => /sell/i.test(m) },
];

function classify(method: string | null): { key: CategoryKey; label: string; color: string } {
  const m = method ?? "";
  const hit = CATEGORIES.find((c) => c.match(m));
  return hit ?? { key: "other", label: "Інше", color: MUTED };
}

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

export default function SalesMapPage() {
  const mapContainer = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [lots, setLots] = useState<MapLot[]>([]);
  const [selected, setSelected] = useState<MapLot | null>(null);
  const [loading, setLoading] = useState(true);
  const [totalGeocoded, setTotalGeocoded] = useState(0);
  const [totalLots, setTotalLots] = useState(0);
  const [activeKeys, setActiveKeys] = useState<Set<CategoryKey>>(
    new Set(["sale", "lease", "land_rental", "privatization", "other"])
  );
  const [is3D, setIs3D] = useState(true);

  useEffect(() => {
    track("sales_map_view");

    Promise.all([
      supabase
        .from("sale_lots")
        .select("id, title, selling_method, value_amount, currency, region, locality, lat, lng")
        .not("lat", "is", null)
        .not("lng", "is", null)
        .limit(3000),
      supabase.from("sale_lots").select("id", { count: "exact", head: true }),
    ]).then(([lotsRes, totalRes]) => {
      setLots((lotsRes.data ?? []) as MapLot[]);
      setTotalGeocoded(lotsRes.data?.length ?? 0);
      setTotalLots(totalRes.count ?? 0);
      setLoading(false);
    });
  }, []);

  // Скільки лотів кожної категорії — для легенди (лічильники + чекбокси).
  const categoryCounts = useMemo(() => {
    const counts: Record<CategoryKey, number> = { sale: 0, lease: 0, land_rental: 0, privatization: 0, other: 0 };
    for (const lot of lots) counts[classify(lot.selling_method).key]++;
    return counts;
  }, [lots]);

  const filteredFeatures = useMemo(
    () =>
      lots
        .filter((lot) => activeKeys.has(classify(lot.selling_method).key))
        .map((lot) => ({
          type: "Feature" as const,
          properties: { id: lot.id, color: classify(lot.selling_method).color },
          geometry: { type: "Point" as const, coordinates: [lot.lng, lot.lat] },
        })),
    [lots, activeKeys]
  );

  // Ініціалізація карти — один раз, щойно з'явились перші лоти.
  useEffect(() => {
    if (!mapContainer.current || mapRef.current || lots.length === 0) return;

    const map = new maplibregl.Map({
      container: mapContainer.current,
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: [31.1656, 48.3794], // географічний центр України
      zoom: 5.3,
      pitch: 45,
      bearing: -8,
      attributionControl: { compact: true },
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");

    map.on("load", () => {
      map.addSource("lots", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
        cluster: true,
        clusterRadius: 45,
      });

      map.addLayer({
        id: "clusters",
        type: "circle",
        source: "lots",
        filter: ["has", "point_count"],
        paint: {
          "circle-color": GREEN,
          "circle-radius": ["step", ["get", "point_count"], 16, 10, 22, 50, 28],
          "circle-opacity": 0.85,
          "circle-stroke-width": 2,
          "circle-stroke-color": "#fff",
        },
      });
      map.addLayer({
        id: "cluster-count",
        type: "symbol",
        source: "lots",
        filter: ["has", "point_count"],
        layout: { "text-field": "{point_count_abbreviated}", "text-size": 13, "text-font": ["Noto Sans Bold"] },
        paint: { "text-color": "#fff" },
      });
      map.addLayer({
        id: "unclustered-point",
        type: "circle",
        source: "lots",
        filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-color": ["get", "color"],
          "circle-radius": 7,
          "circle-stroke-width": 2,
          "circle-stroke-color": "#fff",
        },
      });

      map.on("click", "clusters", (e) => {
        const features = map.queryRenderedFeatures(e.point, { layers: ["clusters"] });
        const clusterId = features[0]?.properties?.cluster_id;
        const source = map.getSource("lots") as maplibregl.GeoJSONSource;
        source.getClusterExpansionZoom(clusterId).then((zoom) => {
          map.easeTo({ center: (features[0].geometry as any).coordinates, zoom });
        });
      });

      map.on("mouseenter", "clusters", () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", "clusters", () => (map.getCanvas().style.cursor = ""));
      map.on("mouseenter", "unclustered-point", () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", "unclustered-point", () => (map.getCanvas().style.cursor = ""));

      setMapReady(true);
    });

    return () => {
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lots.length > 0]);

  // Клік по точці — окремий ефект, бо йому потрібен актуальний список lots
  // (замикання з ефекту ініціалізації карти інакше "застигло" б на порожньому масиві).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const handler = (e: maplibregl.MapLayerMouseEvent) => {
      const id = e.features?.[0]?.properties?.id;
      const lot = lots.find((l) => l.id === id);
      if (lot) setSelected(lot);
    };
    map.on("click", "unclustered-point", handler);
    return () => {
      map.off("click", "unclustered-point", handler);
    };
  }, [lots, mapReady]);

  // Дані джерела — перебудовуються при зміні активних категорій легенди.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const source = map.getSource("lots") as maplibregl.GeoJSONSource | undefined;
    source?.setData({ type: "FeatureCollection", features: filteredFeatures });
  }, [filteredFeatures, mapReady]);

  function toggleCategory(key: CategoryKey) {
    setActiveKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggle3D() {
    const map = mapRef.current;
    if (!map) return;
    const next = !is3D;
    setIs3D(next);
    map.easeTo({ pitch: next ? 55 : 0, bearing: next ? -8 : 0, duration: 600 });
  }

  return (
    <div style={{ position: "relative", height: "calc(100vh - 65px)" }}>
      <div
        style={{
          position: "absolute",
          top: 16,
          left: 16,
          zIndex: 5,
          background: "#fff",
          border: `1px solid ${LINE}`,
          borderRadius: 14,
          padding: "12px 18px",
          boxShadow: "0 8px 24px rgba(0,0,0,0.1)",
          maxWidth: 280,
        }}
      >
        <Link href="/sales" style={{ color: MUTED, fontSize: 12.5 }}>← Список лотів</Link>
        <div style={{ fontWeight: 600, fontSize: 14, marginTop: 6 }}>Карта аукціонів</div>
        <div style={{ color: MUTED, fontSize: 12, marginTop: 2 }}>
          {loading ? "Завантаження…" : `${totalGeocoded.toLocaleString("uk-UA")} з ${totalLots.toLocaleString("uk-UA")} лотів на карті`}
        </div>
        {!loading && totalGeocoded < totalLots && (
          <div style={{ color: MUTED, fontSize: 11, marginTop: 4, lineHeight: 1.4 }}>
            Решта ще геокодується — карта поповнюється поступово.
          </div>
        )}
      </div>

      {/* Легенда з категоріями — клік по пункту вмикає/вимикає категорію на карті */}
      <div
        style={{
          position: "absolute",
          top: 16,
          right: 60,
          zIndex: 5,
          background: "#fff",
          border: `1px solid ${LINE}`,
          borderRadius: 14,
          padding: "12px 16px",
          boxShadow: "0 8px 24px rgba(0,0,0,0.1)",
        }}
      >
        <div style={{ fontSize: 11, color: MUTED, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 8 }}>
          Тип лота
        </div>
        {[...CATEGORIES, { key: "other" as CategoryKey, label: "Інше", color: MUTED, match: () => false }].map((c) => (
          <label
            key={c.key}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              fontSize: 13,
              padding: "4px 0",
              cursor: "pointer",
              opacity: activeKeys.has(c.key) ? 1 : 0.4,
            }}
          >
            <input
              type="checkbox"
              checked={activeKeys.has(c.key)}
              onChange={() => toggleCategory(c.key)}
              style={{ accentColor: c.color }}
            />
            <span style={{ width: 10, height: 10, borderRadius: "50%", background: c.color, flexShrink: 0 }} />
            {c.label}
            <span style={{ color: MUTED, marginLeft: "auto", fontSize: 12 }}>{categoryCounts[c.key]}</span>
          </label>
        ))}
      </div>

      {/* Перемикач 2D/3D — 3D нахиляє камеру й вмикає об'ємні будівлі базової карти (видно при наближенні на рівень міста) */}
      <button
        onClick={toggle3D}
        style={{
          position: "absolute",
          top: 16,
          right: 16,
          zIndex: 5,
          width: 36,
          height: 36,
          borderRadius: 10,
          border: `1px solid ${LINE}`,
          background: "#fff",
          boxShadow: "0 8px 24px rgba(0,0,0,0.1)",
          fontSize: 11,
          fontWeight: 700,
          color: is3D ? GREEN : "#1C1B1A",
          cursor: "pointer",
        }}
        title={is3D ? "Перейти у 2D" : "Перейти у 3D"}
      >
        {is3D ? "3D" : "2D"}
      </button>

      <div ref={mapContainer} style={{ position: "absolute", inset: 0 }} />

      {selected && (
        <div
          style={{
            position: "absolute",
            left: 16,
            bottom: 16,
            zIndex: 6,
            maxWidth: 360,
            background: "#fff",
            border: `1px solid ${LINE}`,
            borderRadius: 16,
            padding: "18px 20px",
            boxShadow: "0 -8px 32px rgba(0,0,0,0.18)",
          }}
        >
          <button
            onClick={() => setSelected(null)}
            style={{ position: "absolute", top: 12, right: 12, background: "none", border: "none", color: MUTED, cursor: "pointer", fontSize: 16 }}
          >
            ✕
          </button>
          <div style={{ fontSize: 11, color: classify(selected.selling_method).color, fontWeight: 600, textTransform: "uppercase", marginBottom: 6 }}>
            {METHOD_LABELS[selected.selling_method ?? ""] ?? selected.selling_method ?? "—"}
          </div>
          <div style={{ fontSize: 14, fontWeight: 500, marginBottom: 8, lineHeight: 1.4, paddingRight: 20 }}>
            {selected.title.length > 90 ? selected.title.slice(0, 90) + "…" : selected.title}
          </div>
          <div style={{ fontSize: 15, fontWeight: 700, color: GREEN, marginBottom: 4 }}>
            {formatMoney(selected.value_amount, selected.currency)}
          </div>
          <div style={{ fontSize: 12.5, color: MUTED, marginBottom: 14 }}>
            {[selected.locality, selected.region].filter(Boolean).join(", ")}
          </div>
          <Link
            href={`/sales/${selected.id}`}
            style={{ display: "inline-block", padding: "9px 18px", borderRadius: 100, background: GREEN, color: "#fff", fontSize: 13, fontWeight: 600, textDecoration: "none" }}
          >
            Детальніше →
          </Link>
        </div>
      )}
    </div>
  );
}
