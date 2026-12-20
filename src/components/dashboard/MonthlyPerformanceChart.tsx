import React, { useMemo } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  LabelList,
} from 'recharts';
import type { PerformanceRecord } from '../../types';

interface MonthlyPerformanceChartProps {
  records: PerformanceRecord[];
}

interface MonthlyDatum {
  yearMonth: string;
  label: string;
  contracts: number;
  visitors: number;
  isLatest: boolean;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: MonthlyDatum }>;
}

const ChartTooltip: React.FC<CustomTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0].payload;

  return (
    <div className="rounded-xl bg-slate-900 px-3 py-2 text-[11px] text-white shadow-lg">
      <div className="font-bold text-slate-100 mb-1">
        {item.yearMonth}
        {item.isLatest ? ' (최근 월)' : ''}
      </div>
      <div className="flex items-center justify-between gap-3 text-blue-300">
        <span>유효 계약</span>
        <span className="font-bold">{item.contracts}건</span>
      </div>
      <div className="flex items-center justify-between gap-3 text-amber-300">
        <span>내방 고객</span>
        <span className="font-bold">{item.visitors}팀 유치</span>
      </div>
    </div>
  );
};

export const MonthlyPerformanceChart: React.FC<MonthlyPerformanceChartProps> = ({ records }) => {
  const { monthlyData, yMax } = useMemo(() => {
    // Group by last 6 months (including current month) using existing dashboard criteria
    const now = new Date();
    const months: string[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      months.push(`${yyyy}-${mm}`);
    }

    const data: MonthlyDatum[] = months.map((m, idx) => {
      const monthRecords = records.filter((r) => r.yearMonth === m);
      const validContracts = monthRecords
        .filter((r) => r.type === 'contract' && r.status === 'completed')
        .reduce((sum, r) => sum + (r.contractCount || 1), 0);
      const totalVisitors = monthRecords.filter((r) => r.type === 'visitor').length;

      const [, month] = m.split('-');
      const label = `${parseInt(month, 10)}월`;

      return {
        yearMonth: m,
        label,
        contracts: validContracts,
        visitors: totalVisitors,
        isLatest: idx === months.length - 1,
      };
    });

    const maxValue = Math.max(...data.flatMap((d) => [d.contracts, d.visitors]), 0);
    const computedMax = maxValue === 0 ? 5 : Math.max(maxValue + 1, Math.ceil(maxValue * 1.25));

    return { monthlyData: data, yMax: computedMax };
  }, [records]);

  const latestIndex = monthlyData.length - 1;

  const renderValueLabel = (color: string, latestColor: string) => (props: {
    x?: string | number;
    y?: string | number;
    width?: string | number;
    value?: string | number | boolean | null;
    index?: number;
  }) => {
    const x = Number(props.x ?? 0);
    const y = Number(props.y ?? 0);
    const width = Number(props.width ?? 0);
    const isLatest = props.index === latestIndex;
    const displayValue = props.value ?? 0;

    return (
      <text
        x={x + width / 2}
        y={y - 6}
        textAnchor="middle"
        fill={isLatest ? latestColor : color}
        fontSize={isLatest ? 11 : 10}
        fontWeight={isLatest ? 800 : 600}
      >
        {String(displayValue)}
      </text>
    );
  };

  const renderXAxisTick = (props: {
    x?: string | number;
    y?: string | number;
    payload?: { value: string; index: number };
  }) => {
    const x = Number(props.x ?? 0);
    const y = Number(props.y ?? 0);
    const label = props.payload?.value ?? '';
    const isLatest = props.payload?.index === latestIndex;

    return (
      <text
        x={x}
        y={y + 14}
        textAnchor="middle"
        fill={isLatest ? '#1d4ed8' : '#64748b'}
        fontSize={11}
        fontWeight={isLatest ? 800 : 600}
      >
        {label}
      </text>
    );
  };

  return (
    <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 sm:pb-4 border-b border-slate-100">
        <div>
          <h3 className="font-bold text-slate-800 text-xs sm:text-sm">최근 6개월 실적 추이</h3>
          <p className="text-[10px] sm:text-[11px] text-slate-500 mt-0.5">
            월별 유효 계약 건수 및 내방 상담(팀) · 가장 최근 월 강조 표시
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:gap-4 text-[11px] sm:text-xs">
          <div className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 sm:h-3 sm:w-3 rounded-xs bg-blue-400"></span>
            <span className="h-2.5 w-2.5 sm:h-3 sm:w-3 rounded-xs bg-blue-700 -ml-1 ring-1 ring-white"></span>
            <span className="font-semibold text-slate-600">유효 계약 (건)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 sm:h-3 sm:w-3 rounded-xs bg-amber-300"></span>
            <span className="h-2.5 w-2.5 sm:h-3 sm:w-3 rounded-xs bg-amber-600 -ml-1 ring-1 ring-white"></span>
            <span className="font-semibold text-slate-600">내방 고객 (팀)</span>
          </div>
        </div>
      </div>

      {/* Vertical Bar Chart (Recharts) */}
      <div className="mt-4 h-56 sm:h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={monthlyData}
            margin={{ top: 24, right: 8, left: -12, bottom: 4 }}
            barGap={4}
            barCategoryGap="22%"
          >
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
            <XAxis
              dataKey="label"
              axisLine={{ stroke: '#cbd5e1' }}
              tickLine={false}
              interval={0}
              tick={renderXAxisTick}
            />
            <YAxis
              domain={[0, yMax]}
              allowDecimals={false}
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 10, fill: '#64748b' }}
              width={36}
            />
            <Tooltip
              content={<ChartTooltip />}
              cursor={{ fill: '#f1f5f9', radius: 6 }}
            />
            <Bar
              dataKey="contracts"
              name="유효 계약 (건)"
              radius={[6, 6, 0, 0]}
              maxBarSize={28}
              isAnimationActive={false}
            >
              {monthlyData.map((entry) => (
                <Cell
                  key={`contract-${entry.yearMonth}`}
                  fill={entry.isLatest ? '#1d4ed8' : '#60a5fa'}
                />
              ))}
              <LabelList
                dataKey="contracts"
                content={renderValueLabel('#2563eb', '#1e3a8a')}
              />
            </Bar>
            <Bar
              dataKey="visitors"
              name="내방 고객 (팀)"
              radius={[6, 6, 0, 0]}
              maxBarSize={28}
              isAnimationActive={false}
            >
              {monthlyData.map((entry) => (
                <Cell
                  key={`visitor-${entry.yearMonth}`}
                  fill={entry.isLatest ? '#d97706' : '#fcd34d'}
                />
              ))}
              <LabelList
                dataKey="visitors"
                content={renderValueLabel('#b45309', '#92400e')}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

