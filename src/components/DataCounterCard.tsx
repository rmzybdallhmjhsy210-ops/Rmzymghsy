import { Activity, Database, RotateCcw } from 'lucide-react';
import { formatDataSize } from '../utils/networkMetrics';

interface DataCounterCardProps {
  totalDownloadedBytes: number;
  sessionDownloadedBytes: number;
  concurrency: number;
  isActive: boolean;
  isCheckingOnce: boolean;
  onResetCounter: () => void;
  onRunQuickCheck: () => void;
}

export function DataCounterCard({
  totalDownloadedBytes,
  sessionDownloadedBytes,
  concurrency,
  isActive,
  isCheckingOnce,
  onResetCounter,
  onRunQuickCheck,
}: DataCounterCardProps) {
  const totalFormatted = formatDataSize(totalDownloadedBytes);
  const sessionFormatted = formatDataSize(sessionDownloadedBytes);

  return (
    <section
      aria-label="عداد البيانات المحملة"
      className="rounded-2xl border border-slate-800/90 bg-[#121922] p-5"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Database className="h-4 w-4 text-sky-400 shrink-0" />
          <h2 className="font-display text-sm font-bold text-slate-100">
            كمية البيانات المحملة
          </h2>
        </div>

        <button
          type="button"
          onClick={onResetCounter}
          data-testid="reset-data-button"
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0E141C] px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-slate-700 hover:text-white cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>تصفير العداد</span>
        </button>
      </div>

      {/* Primary Total & Session Metrics */}
      <div className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-slate-800/70 bg-[#0D131A] px-4 py-3">
          <span className="block text-xs text-slate-400">الإجمالي المحمّل</span>
          <div className="mt-1 flex items-baseline gap-1.5" dir="ltr">
            <span
              data-testid="total-data-value"
              className="font-mono-num text-2xl font-bold text-white"
            >
              {totalFormatted.value}
            </span>
            <span
              data-testid="total-data-unit"
              className="font-mono-num text-xs font-semibold text-sky-400"
            >
              {totalFormatted.unit}
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800/70 bg-[#0D131A] px-4 py-3">
          <span className="block text-xs text-slate-400">بيانات الجلسة الحالية</span>
          <div className="mt-1 flex items-baseline gap-1.5" dir="ltr">
            <span
              data-testid="session-data-value"
              className="font-mono-num text-2xl font-bold text-slate-100"
            >
              {sessionFormatted.value}
            </span>
            <span className="font-mono-num text-xs font-semibold text-slate-400">
              {sessionFormatted.unit}
            </span>
          </div>
        </div>
      </div>

      {/* Channels & Instant Test Trigger */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 pt-3.5 text-xs text-slate-400">
        <span>
          قنوات الاتصال المتوازية:{' '}
          <strong className="font-mono-num text-slate-200">
            {isActive ? concurrency : 0}
          </strong>
        </span>

        <button
          type="button"
          onClick={onRunQuickCheck}
          disabled={isActive || isCheckingOnce}
          data-testid="quick-check-button"
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
        >
          <Activity className="h-3.5 w-3.5 text-emerald-400" />
          <span>{isCheckingOnce ? 'جاري الفحص...' : 'قياس سرعة سريع'}</span>
        </button>
      </div>
    </section>
  );
}
