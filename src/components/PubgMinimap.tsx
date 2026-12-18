import React from 'react';
import { ARENA_RADIUS } from '../game/models';
import { RadarActor, ZONE_MAPS, ZoneMapId } from '../game/types';

interface PubgMinimapProps {
  mapId: ZoneMapId;
  zoneRadius: number;
  targetZoneRadius: number;
  zoneCenterX: number;
  zoneCenterZ: number;
  actors: RadarActor[];
  compact?: boolean;
}

export const PubgMinimap: React.FC<PubgMinimapProps> = ({
  mapId,
  zoneRadius,
  targetZoneRadius,
  zoneCenterX,
  zoneCenterZ,
  actors,
  compact = false,
}) => {
  const size = compact ? 88 : 116;
  const worldToSvg = (wx: number, wz: number) => {
    const scale = (size / 2 - 4) / ARENA_RADIUS;
    return {
      cx: size / 2 + wx * scale,
      cy: size / 2 + wz * scale,
    };
  };

  const scaleR = (r: number) => Math.max(2, (r / ARENA_RADIUS) * (size / 2 - 4));
  const zoneCenter = worldToSvg(zoneCenterX, zoneCenterZ);
  const mapCfg = ZONE_MAPS[mapId];

  return (
    <div
      className="relative rounded-lg border border-amber-500/40 bg-slate-950/90 overflow-hidden shadow-lg"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {/* Map background */}
        <rect width={size} height={size} fill="#0c131d" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={size / 2 - 4}
          fill={mapCfg.groundAccent}
          fillOpacity={0.35}
          stroke="rgba(148,163,184,0.28)"
          strokeWidth={1}
        />

        {/* Tactical grid crosshair */}
        <line
          x1={size / 2}
          y1={4}
          x2={size / 2}
          y2={size - 4}
          stroke="rgba(148,163,184,0.14)"
          strokeWidth={0.7}
        />
        <line
          x1={4}
          y1={size / 2}
          x2={size - 4}
          y2={size / 2}
          stroke="rgba(148,163,184,0.14)"
          strokeWidth={0.7}
        />

        {/* Next White Safe Zone */}
        <circle
          cx={zoneCenter.cx}
          cy={zoneCenter.cy}
          r={scaleR(targetZoneRadius)}
          fill="none"
          stroke="rgba(255,255,255,0.75)"
          strokeWidth={1}
          strokeDasharray="3 2"
        />

        {/* Current Blue Zone */}
        <circle
          cx={zoneCenter.cx}
          cy={zoneCenter.cy}
          r={scaleR(zoneRadius)}
          fill="none"
          stroke="#38bdf8"
          strokeWidth={1.6}
        />

        {/* Actors */}
        {actors.map((a) => {
          const p = worldToSvg(a.x, a.z);
          if (a.kind === 'self') {
            return (
              <circle
                key={a.id}
                cx={p.cx}
                cy={p.cy}
                r={3.2}
                fill="#f59e0b"
                stroke="#ffffff"
                strokeWidth={1}
              />
            );
          }
          if (a.kind === 'ally') {
            return (
              <circle key={a.id} cx={p.cx} cy={p.cy} r={2.4} fill="#38bdf8" />
            );
          }
          if (a.kind === 'boss') {
            return (
              <rect
                key={a.id}
                x={p.cx - 3}
                y={p.cy - 3}
                width={6}
                height={6}
                fill="#e11d48"
                stroke="#fef08a"
                strokeWidth={0.8}
              />
            );
          }
          return (
            <circle key={a.id} cx={p.cx} cy={p.cy} r={2.1} fill="#f43f5e" />
          );
        })}
      </svg>
    </div>
  );
};
