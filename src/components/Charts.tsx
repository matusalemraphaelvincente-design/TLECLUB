import React, { useState } from 'react';
import { formatCurrency } from '../types';

export interface MonthlyBarDatum {
  label: string;
  income: number;
  expense: number;
}

export function FinancialTrendChart({ data }: { data: MonthlyBarDatum[] }) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const maxVal = Math.max(
    100,
    ...data.flatMap((d) => [d.income, d.expense]),
  );

  if (data.length === 0) {
    return (
      <div className="h-56 flex items-center justify-center text-sm text-slate-500 border border-dashed border-stone-200 rounded-lg">
        No monthly ledger entries recorded yet.
      </div>
    );
  }

  return (
    <div className="w-full">
      <div className="flex items-center justify-between mb-4 text-xs text-slate-600">
        <div className="flex items-center gap-5">
          <span className="inline-flex items-center gap-2">
            <span className="w-3 h-3 rounded-sm bg-[#059669]" />
            Income
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="w-3 h-3 rounded-sm bg-[#D97706]" />
            Expenses
          </span>
        </div>
        {hoveredIndex !== null && data[hoveredIndex] && (
          <div className="font-mono tabular-nums text-slate-800">
            {data[hoveredIndex].label}: +{formatCurrency(data[hoveredIndex].income)} / -
            {formatCurrency(data[hoveredIndex].expense)}
          </div>
        )}
      </div>

      <div className="relative h-52 flex items-end gap-3 pt-6 pb-8 border-b border-stone-200">
        {data.map((d, idx) => {
          const incomePct = Math.round((d.income / maxVal) * 100);
          const expensePct = Math.round((d.expense / maxVal) * 100);
          return (
            <div
              key={d.label}
              onMouseEnter={() => setHoveredIndex(idx)}
              onMouseLeave={() => setHoveredIndex(null)}
              className="flex-1 h-full flex flex-col justify-end items-center group cursor-pointer relative"
            >
              <div className="w-full max-w-[54px] h-full flex items-end justify-center gap-1.5">
                <div
                  style={{ height: `${Math.max(incomePct, d.income > 0 ? 4 : 0)}%` }}
                  className="w-1/2 bg-[#059669] group-hover:bg-[#047857] rounded-t transition-all duration-200"
                  title={`${d.label} Income: ${formatCurrency(d.income)}`}
                />
                <div
                  style={{ height: `${Math.max(expensePct, d.expense > 0 ? 4 : 0)}%` }}
                  className="w-1/2 bg-[#D97706] group-hover:bg-[#B45309] rounded-t transition-all duration-200"
                  title={`${d.label} Expense: ${formatCurrency(d.expense)}`}
                />
              </div>
              <span className="absolute -bottom-6 text-[11px] font-mono text-slate-500 whitespace-nowrap">
                {d.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface PollChartItem {
  optionId: string;
  label: string;
  count: number;
}

export function PollResultsChart({
  items,
  totalVotes,
}: {
  items: PollChartItem[];
  totalVotes: number;
}) {
  const safeTotal = Math.max(totalVotes, items.reduce((acc, i) => acc + i.count, 0), 1);

  return (
    <div className="space-y-3.5">
      {items.map((item, idx) => {
        const pct = totalVotes === 0 && items.every((i) => i.count === 0)
          ? 0
          : Math.round((item.count / safeTotal) * 100);
        const barColor =
          idx === 0
            ? 'bg-[#059669]'
            : idx === 1
            ? 'bg-[#D97706]'
            : 'bg-slate-700';

        return (
          <div key={item.optionId} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-4 text-sm">
              <span className="font-medium text-slate-800 leading-snug">{item.label}</span>
              <span className="font-mono tabular-nums text-xs text-slate-600 shrink-0">
                {item.count} {item.count === 1 ? 'vote' : 'votes'} · {pct}%
              </span>
            </div>
            <div className="h-2.5 w-full bg-stone-100 rounded-full overflow-hidden border border-stone-200/70">
              <div
                style={{ width: `${pct}%` }}
                className={`h-full ${barColor} rounded-full transition-all duration-300`}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export interface CategorySlice {
  label: string;
  value: number;
  color: string;
}

export function CategoryBreakdownChart({ slices }: { slices: CategorySlice[] }) {
  const total = slices.reduce((acc, s) => acc + s.value, 0);
  if (total === 0) {
    return (
      <div className="h-40 flex items-center justify-center text-sm text-slate-500">
        No category data available yet.
      </div>
    );
  }

  let cumulative = 0;
  const radius = 44;
  const circumference = 2 * Math.PI * radius;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <svg viewBox="0 0 120 120" className="w-32 h-32 shrink-0 -rotate-90">
        <circle
          cx="60"
          cy="60"
          r={radius}
          fill="transparent"
          stroke="#E7E5E4"
          strokeWidth="14"
        />
        {slices.map((slice) => {
          const fraction = slice.value / total;
          const dashArray = `${fraction * circumference} ${circumference}`;
          const dashOffset = -cumulative * circumference;
          cumulative += fraction;
          return (
            <circle
              key={slice.label}
              cx="60"
              cy="60"
              r={radius}
              fill="transparent"
              stroke={slice.color}
              strokeWidth="14"
              strokeDasharray={dashArray}
              strokeDashoffset={dashOffset}
            />
          );
        })}
      </svg>

      <div className="flex-1 w-full space-y-2">
        {slices.map((slice) => {
          const pct = Math.round((slice.value / total) * 100);
          return (
            <div key={slice.label} className="flex items-center justify-between text-xs gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-sm shrink-0"
                  style={{ backgroundColor: slice.color }}
                />
                <span className="text-slate-700 truncate">{slice.label}</span>
              </div>
              <span className="font-mono tabular-nums text-slate-900 shrink-0">
                {formatCurrency(slice.value)} ({pct}%)
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
