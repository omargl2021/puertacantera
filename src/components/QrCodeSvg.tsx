import { useId, useMemo } from 'react';
import { buildQrMatrix } from '../utils/portalLogic';

interface QrCodeSvgProps {
  code: string;
  size?: number;
  fillContainer?: boolean;
  tone?: 'ink' | 'bronze';
  background?: string;
  className?: string;
}

export function QrCodeSvg({
  code,
  size = 148,
  fillContainer = false,
  tone = 'ink',
  background = '#FFFFFF',
  className,
}: QrCodeSvgProps) {
  const matrix = useMemo(() => buildQrMatrix(code), [code]);
  const rawId = useId();
  const gradientId = `qr-bronze-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const cells = matrix.length;
  const padding = 2;
  const viewSize = cells + padding * 2;
  const moduleFill = tone === 'bronze' ? `url(#${gradientId})` : '#171411';

  return (
    <svg
      width={fillContainer ? '100%' : size}
      height={fillContainer ? '100%' : size}
      viewBox={`0 0 ${viewSize} ${viewSize}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={`Código QR ${code}`}
      className={
        className ??
        (fillContainer
          ? 'block h-full w-full bg-white'
          : 'shrink-0 rounded-xl border border-line bg-white p-1')
      }
    >
      {tone === 'bronze' && (
        <defs>
          <linearGradient id={gradientId} x1={0} y1={0} x2={viewSize} y2={viewSize} gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#9B6E33" />
            <stop offset="28%" stopColor="#6D4619" />
            <stop offset="52%" stopColor="#8E6128" />
            <stop offset="78%" stopColor="#52310E" />
            <stop offset="100%" stopColor="#3B2108" />
          </linearGradient>
        </defs>
      )}
      <rect x="0" y="0" width={viewSize} height={viewSize} fill={background} />
      {matrix.map((row, r) =>
        row.map((filled, c) =>
          filled ? (
            <rect
              key={`${r}-${c}`}
              x={c + padding}
              y={r + padding}
              width="1"
              height="1"
              fill={moduleFill}
            />
          ) : null,
        ),
      )}
    </svg>
  );
}
