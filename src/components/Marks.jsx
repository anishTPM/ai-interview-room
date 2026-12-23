// The world's drawn marks: icons and ink stamps.
import { useId } from 'react';

const PATHS = {
  arrow: 'M4 12h15M13 6l6 6-6 6',
  mic: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3',
  micOff: 'M9 9v3a3 3 0 0 0 5.1 2.1M15 10V6a3 3 0 0 0-5.7-1.3M5.5 11.5a6.5 6.5 0 0 0 10.7 5M18.5 11.5a6.5 6.5 0 0 1-.6 2.7M12 18v3M3 3l18 18',
  cam: 'M3 7.5h12v9H3zM15 10.5l6-3v9l-6-3',
  camOff: 'M3 7.5h9M15 12v4.5H3v-9M15 10.5l6-3v9l-6-3M3 3l18 18',
  doc: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 15.5h6M9 9h2',
  end: 'M5 5l14 14M19 5L5 19',
  copy: 'M8 8h11v13H8zM5 16H4V3h11v1',
  download: 'M12 3v12M7 10l5 5 5-5M4 20h16',
  stop: 'M6 6h12v12H6z',
};

export function Icon({ name, className = 'icon', title = undefined }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden={title ? undefined : true} role={title ? 'img' : undefined}>
      {title && <title>{title}</title>}
      <path d={PATHS[name]} />
    </svg>
  );
}

/** A circular ink stamp with text around the rim and a figure in the middle. */
export function Stamp({ rim, center, sub = undefined, size = 150, red = false, rotate = -8, label }) {
  const id = useId().replace(/:/g, '');
  const r = 58;
  return (
    <svg className={`stamp ${red ? 'red' : ''}`} width={size} height={size} viewBox="0 0 160 160" role="img" aria-label={label || `${center} ${sub || ''} ${rim}`} style={{ transform: `rotate(${rotate}deg)` }}>
      <defs>
        <path id={`rim-${id}`} d={`M80,80 m-${r},0 a${r},${r} 0 1,1 ${r * 2},0 a${r},${r} 0 1,1 -${r * 2},0`} />
        <filter id={`ink-${id}`}>
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" />
          <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.6 1.35" />
          <feComposite in="SourceGraphic" operator="in" />
        </filter>
      </defs>
      <g filter={`url(#ink-${id})`} opacity="0.88">
        <circle cx="80" cy="80" r="74" fill="none" stroke="currentColor" strokeWidth="2.5" />
        <circle cx="80" cy="80" r="44" fill="none" stroke="currentColor" strokeWidth="1.2" />
        <text fontSize="12.5" letterSpacing="3">
          <textPath href={`#rim-${id}`} startOffset="2%">{rim}</textPath>
        </text>
        <text className="num" x="80" y={sub ? 88 : 93} textAnchor="middle" fontSize={String(center).length > 6 ? 17 : String(center).length > 3 ? 22 : 38}>
          {center}
        </text>
        {sub && (
          <text x="80" y="106" textAnchor="middle" fontSize="9.5" letterSpacing="2">
            {sub}
          </text>
        )}
      </g>
    </svg>
  );
}
