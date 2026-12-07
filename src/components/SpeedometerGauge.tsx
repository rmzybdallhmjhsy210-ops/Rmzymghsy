import { Power, Zap } from 'lucide-react';
import {
  calculateGaugeProgress,
  formatSpeed,
  getDynamicGaugeCeiling,
} from '../utils/networkMetrics';

interface SpeedometerGaugeProps {
  currentSpeedBps: number;
  peakSpeedBps: number;
  isActive: boolean;
  isCheckingOnce: boolean;
  profileLabelAr: string;
  onToggleBoost: () => void;
}

const RADIUS = 122;
const STROKE_WIDTH = 14;
const CENTER_X = 160;
const CENTER_Y = 150;
// 240-degree sweep from 150 deg to 390 deg
const START_ANGLE = 150;
const SWEEP_ANGLE = 240;

function polarToCartesian(cx: number, cy: number, r: number, angleInDegrees: number) {
  const angleInRadians = (angleInDegrees * Math.PI) / 180.0;
  return {
    x: cx + r * Math.cos(angleInRadians),
    y: cy + r * Math.sin(angleInRadians),
  };
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArcFlag = endAngle - startAngle <= 180 ? '0' : '1';
  return ['M', start.x, start.y, 'A', r, r, 0, largeArcFlag, 0, end.x, end.y].join(' ');
}

export function SpeedometerGauge({
  currentSpeedBps,
  peakSpeedBps,
  isActive,
  isCheckingOnce,
  profileLabelAr,
  onToggleBoost,
}: SpeedometerGaugeProps) {
  const ceilingBps = getDynamicGaugeCeiling(currentSpeedBps, peakSpeedBps);
  const progress = calculateGaugeProgress(currentSpeedBps, ceilingBps);
  const formatted = formatSpeed(currentSpeedBps);
  const ceilingFormatted = formatSpeed(ceilingBps);
  const oneMbProgress = calculateGaugeProgress(1024 * 1024, ceilingBps);

  const trackPath = describeArc(CENTER_X, CENTER_Y, RADIUS, START_ANGLE, START_ANGLE + SWEEP_ANGLE);
  const activeEndAngle = START_ANGLE + SWEEP_ANGLE * progress;
  const activePath =
    progress > 0.005
      ? describeArc(CENTER_X, CENTER_Y, RADIUS, START_ANGLE, activeEndAngle)
      : '';

  const oneMbAngle = START_ANGLE + SWEEP_ANGLE * oneMbProgress;
  const oneMbInner = polarToCartesian(CENTER_X, CENTER_Y, RADIUS - 11, oneMbAngle);
  const oneMbOuter = polarToCartesian(CENTER_X, CENTER_Y, RADIUS + 12, oneMbAngle);
  const oneMbLabelPos = polarToCartesian(CENTER_X, CENTER_Y, RADIUS + 25, oneMbAngle);

  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <section
      aria-label="لوحة التقوية وعداد السرعة الفوري"
      className="relative flex flex-1 flex-col items-center justify-between rounded-2xl border border-slate-800/90 bg-[#121922] px-5 py-6 sm:px-8 sm:py-7"
    >
      {/* Top status line - unboxed metadata */}
      <div className="flex w-full items-center justify-between gap-4 text-xs sm:text-sm text-slate-400">
        <span className="font-medium text-slate-300">
          {isActive
            ? 'الحالة: التقوية نشطة'
            : isCheckingOnce
              ? 'الحالة: جاري فحص السرعة'
              : 'الحالة: في وضع الاستعداد'}
        </span>
        <span className="text-slate-400">
          الوضع: <strong className="font-semibold text-slate-200">{profileLabelAr}</strong>
        </span>
      </div>

      {/* Radial Gauge + Centered Boost Button */}
      <div className="my-auto relative flex w-full max-w-[350px] flex-col items-center py-4">
        <svg
          viewBox="0 0 320 242"
          className="w-full h-auto overflow-visible select-none"
          role="img"
          aria-label={`السرعة الحالية ${formatted.value} ${formatted.unit}`}
        >
          {/* Scale tick marks */}
          {ticks.map((t) => {
            const angle = START_ANGLE + SWEEP_ANGLE * t;
            const p1 = polarToCartesian(CENTER_X, CENTER_Y, RADIUS + 12, angle);
            const p2 = polarToCartesian(CENTER_X, CENTER_Y, RADIUS + 17, angle);
            return (
              <line
                key={t}
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke="#334155"
                strokeWidth="2"
                strokeLinecap="round"
              />
            );
          })}

          {/* Track arc */}
          <path
            d={trackPath}
            fill="none"
            stroke="#1E293B"
            strokeWidth={STROKE_WIDTH}
            strokeLinecap="round"
          />

          {/* Active speed arc */}
          {activePath && (
            <path
              d={activePath}
              fill="none"
              stroke={isActive ? '#10B981' : '#38BDF8'}
              strokeWidth={STROKE_WIDTH}
              strokeLinecap="round"
              className="transition-[stroke] duration-200"
            />
          )}

          {/* 1 MB/s milestone marker */}
          {oneMbProgress >= 0.14 && oneMbProgress <= 1 && (
            <g>
              <line
                x1={oneMbInner.x}
                y1={oneMbInner.y}
                x2={oneMbOuter.x}
                y2={oneMbOuter.y}
                stroke="#F59E0B"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <text
                x={oneMbLabelPos.x}
                y={oneMbLabelPos.y}
                textAnchor="middle"
                dominantBaseline="middle"
                direction="ltr"
                className="fill-amber-400 text-[10px] font-semibold"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                1MB
              </text>
            </g>
          )}

          {/* Scale endpoints with explicit LTR direction and clean clearance */}
          <text
            x="28"
            y="230"
            textAnchor="middle"
            direction="ltr"
            className="fill-slate-400 text-[11px]"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            0
          </text>
          <text
            x="292"
            y="230"
            textAnchor="middle"
            direction="ltr"
            className="fill-slate-400 text-[11px]"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            {`${ceilingFormatted.value} ${ceilingFormatted.unit}`}
          </text>
        </svg>

        {/* Live Speed Readout nested cleanly inside the upper arc */}
        <div className="pointer-events-none absolute top-[68px] flex flex-col items-center text-center">
          <span className="text-xs text-slate-400">سرعة الشبكة الآن</span>
          <div className="mt-0.5 flex items-baseline gap-1.5" dir="ltr">
            <span
              data-testid="live-speed-value"
              className="font-mono-num text-3xl sm:text-4xl font-bold tracking-tight text-white"
            >
              {formatted.value}
            </span>
            <span
              data-testid="live-speed-unit"
              className="font-mono-num text-sm font-semibold text-emerald-400"
            >
              {formatted.unit}
            </span>
          </div>
        </div>

        {/* Central Hero Boost Button positioned cleanly below readout without grazing endpoints */}
        <div className="-mt-12 z-10 flex flex-col items-center">
          <button
            type="button"
            onClick={onToggleBoost}
            aria-pressed={isActive}
            data-testid="central-boost-button"
            className={`group relative flex h-36 w-36 sm:h-40 sm:w-40 flex-col items-center justify-center rounded-full border-2 transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-500/40 active:scale-[0.97] ${
              isActive
                ? 'border-emerald-400 bg-emerald-500 text-slate-950 shadow-[0_0_28px_rgba(16,185,129,0.25)] hover:bg-emerald-400'
                : 'border-slate-700 bg-[#192330] text-slate-100 hover:border-emerald-500/70 hover:bg-[#1E2B3B]'
            }`}
          >
            <span
              className={`mb-2 flex h-11 w-11 items-center justify-center rounded-full transition-colors duration-200 ${
                isActive ? 'bg-slate-950/15 text-slate-950' : 'bg-emerald-500/15 text-emerald-400'
              }`}
            >
              {isActive ? <Power className="h-6 w-6" /> : <Zap className="h-6 w-6" />}
            </span>
            <span className="font-display text-base sm:text-lg font-extrabold leading-tight whitespace-nowrap">
              {isActive ? 'إيقاف التقوية' : 'تقوية لأقصى حد'}
            </span>
            <span
              className={`mt-1 text-[11px] font-medium whitespace-nowrap ${
                isActive ? 'text-slate-900/80' : 'text-slate-400'
              }`}
            >
              {isActive ? 'اضغط للإيقاف الفوري' : 'اضغط لتنشيط الشبكة'}
            </span>
          </button>
        </div>
      </div>

      {/* Bottom Summary Strip */}
      <div className="flex w-full items-center justify-between gap-4 border-t border-slate-800/80 pt-4 text-xs text-slate-400">
        <span>
          أعلى سرعة مسجلة:{' '}
          <strong className="font-mono-num text-slate-200" dir="ltr">
            {formatSpeed(peakSpeedBps).value} {formatSpeed(peakSpeedBps).unit}
          </strong>
        </span>
        <span>
          تنشيط القناة:{' '}
          <strong className={isActive ? 'text-emerald-400' : 'text-slate-300'}>
            {isActive ? 'نشط ومستمر' : 'جاهز للتشغيل'}
          </strong>
        </span>
      </div>
    </section>
  );
}
