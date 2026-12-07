import { formatSpeed } from '../utils/networkMetrics';

interface SpeedWaveformProps {
  history: number[];
  latencyMs: number | null;
  effectiveType: string | null;
  downlinkMbps: number | null;
  isActive: boolean;
}

export function SpeedWaveform({
  history,
  latencyMs,
  effectiveType,
  downlinkMbps,
  isActive,
}: SpeedWaveformProps) {
  const width = 360;
  const height = 96;
  const padY = 8;

  const maxVal = Math.max(256 * 1024, ...history);
  const stepX = width / Math.max(1, history.length - 1);

  const points = history.map((val, idx) => {
    const x = idx * stepX;
    const ratio = Math.min(1, Math.max(0, val / maxVal));
    const y = height - padY - ratio * (height - padY * 2);
    return { x, y };
  });

  const linePath = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');

  const areaPath =
    points.length > 0
      ? `${linePath} L ${width} ${height} L 0 ${height} Z`
      : '';

  const maxFormatted = formatSpeed(maxVal);

  return (
    <section
      aria-label="مخطط استقرار سرعة الشبكة"
      className="rounded-2xl border border-slate-800/90 bg-[#121922] p-5"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-sm font-bold text-slate-200">
          استقرار السرعة في الوقت الفعلي
        </h2>
        <span className="font-mono-num text-xs text-slate-400" dir="ltr">
          Max {maxFormatted.value} {maxFormatted.unit}
        </span>
      </div>

      <div className="mt-3 overflow-hidden rounded-xl border border-slate-800/70 bg-[#0D131A] p-2">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-24 w-full"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="speedAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop
                offset="0%"
                stopColor={isActive ? '#10B981' : '#38BDF8'}
                stopOpacity="0.28"
              />
              <stop
                offset="100%"
                stopColor={isActive ? '#10B981' : '#38BDF8'}
                stopOpacity="0.0"
              />
            </linearGradient>
          </defs>

          {/* Subtle horizontal grid reference */}
          <line
            x1="0"
            y1={height / 2}
            x2={width}
            y2={height / 2}
            stroke="#1E293B"
            strokeDasharray="4 4"
            strokeWidth="1"
          />

          {areaPath && <path d={areaPath} fill="url(#speedAreaGrad)" />}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke={isActive ? '#10B981' : '#38BDF8'}
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </svg>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <span>
          زمن الاستجابة:{' '}
          <strong className="font-mono-num text-slate-200" dir="ltr">
            {latencyMs !== null ? `${latencyMs} ms` : '--'}
          </strong>
        </span>
        {effectiveType && (
          <span>
            نوع الإشارة:{' '}
            <strong className="font-mono-num text-slate-200 uppercase" dir="ltr">
              {effectiveType}
              {downlinkMbps !== null ? ` · ${downlinkMbps} Mbps` : ''}
            </strong>
          </span>
        )}
      </div>
    </section>
  );
}
