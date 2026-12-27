import { memo } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { type MetricInfo, type Row, show } from './api'

// One measure, both worlds, one axis.
export const Chart = memo(function Chart({ info, rows, names }: { info: MetricInfo; rows: Row[][]; names: string[] }) {
  const longest = rows.reduce((a, b) => (b.length > a.length ? b : a), [] as Row[])
  const every = Math.max(1, Math.ceil(longest.length / 300))
  const data = longest
    .filter((_, i) => i % every === 0)
    .map((r, i) => ({ year: r.day / 360, a: rows[0]?.[i * every]?.[info.key], b: rows[1]?.[i * every]?.[info.key] }))
  return (
    <figure className="border border-line bg-panel p-3">
      <figcaption className="mb-1 flex items-baseline justify-between gap-2">
        <span className="font-semibold" title={info.definition}>{info.label}</span>
        <span className="text-xs text-dim">{info.unit}</span>
      </figcaption>
      <div className="h-36">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis dataKey="year" type="number" domain={[0, 'dataMax']} tickFormatter={(v: number) => v.toFixed(0)}
              tick={{ fill: 'var(--dim)', fontSize: 11 }} stroke="var(--line)" tickLine={false} />
            <YAxis width={44} tick={{ fill: 'var(--dim)', fontSize: 11 }} axisLine={false} tickLine={false}
              tickFormatter={(v: number) => (info.unit === 'share' ? `${(v * 100).toFixed(0)}%` : String(+v.toPrecision(3)))} />
            <Tooltip isAnimationActive={false} cursor={{ stroke: 'var(--dim)' }}
              contentStyle={{ background: 'var(--panel)', border: '1px solid var(--line)', fontSize: 12 }}
              itemStyle={{ color: 'var(--ink)' }}
              labelFormatter={(v) => `after ${Number(v).toFixed(1)} years`}
              formatter={(v, name) => [show(v as number, info.unit), name]} />
            <Line dataKey="a" name={names[0]} stroke="var(--world-0)" strokeWidth={2} dot={false} isAnimationActive={false} />
            <Line dataKey="b" name={names[1]} stroke="var(--world-1)" strokeWidth={2} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </figure>
  )
})
