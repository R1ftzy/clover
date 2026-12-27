import { memo, useState } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { type MetricInfo, type Row, show } from './api'

// One measure, both worlds, one axis. The pointer moves on all charts together.
export const Chart = memo(function Chart({ info, rows, names, from }: { info: MetricInfo; rows: Row[][]; names: string[]; from: number }) {
  const [help, setHelp] = useState(false)
  const longest = rows.reduce((a, b) => (b.length > a.length ? b : a), [] as Row[])
  const first = Math.max(0, longest.findIndex((r) => r.day / 360 >= from))
  const start = from ? Math.floor(from) : 0, end = longest.length ? longest.at(-1)!.day / 360 : 0
  const gap = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((g) => (end - start) / g <= 6) ?? 5000
  const ticks = Array.from({ length: Math.floor((end - start) / gap) + 1 }, (_, i) => start + i * gap)
  const every = Math.max(1, Math.ceil((longest.length - first) / 300))
  const data = longest.flatMap((r, i) => i < first || (i - first) % every ? []
    : [{ year: r.day / 360, a: rows[0]?.[i]?.[info.key], b: rows[1]?.[i]?.[info.key] }])
  return (
    <figure className="border border-line bg-panel p-3">
      <figcaption>
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-semibold">{info.label} <span className="text-xs font-normal text-dim">{info.unit === 'share' ? '' : info.unit}</span></h3>
          <button className="size-6 shrink-0 border border-line text-xs text-dim hover:border-ink hover:text-ink" aria-expanded={help}
            aria-label={`What does ${info.label} mean?`} onClick={() => setHelp(!help)}>?</button>
        </div>
        <p className="flex flex-wrap gap-x-4">
          {names.map((n, w) => (
            <span key={n} className="flex items-center gap-1.5"><i className="h-0.5 w-3" style={{ background: `var(--world-${w})` }} />
              <span className="text-xs text-dim">{n}</span>{data.length > 0 && <b className="font-mono">{show(rows[w]?.at(-1)?.[info.key], info.unit)}</b>}</span>
          ))}
        </p>
        {help && <p className="my-1 border-l-2 border-line pl-2 text-xs text-dim">{info.definition}</p>}
      </figcaption>
      <div className="mt-2 h-40">
        {!data.length ? <p className="grid h-full place-items-center text-dim">The first values come after one month.</p> : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} syncId="run" syncMethod="value" margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--line)" />
              <XAxis dataKey="year" type="number" domain={[start, Math.max(end, start + 0.1)]} ticks={ticks}
                tick={{ fill: 'var(--dim)', fontSize: 11 }} stroke="var(--line)" tickLine={false} />
              <YAxis width={44} tick={{ fill: 'var(--dim)', fontSize: 11 }} axisLine={false} tickLine={false}
                tickFormatter={(v: number) => (info.unit === 'share' ? `${+(v * 100).toFixed(1)}%` : String(+v.toPrecision(3)))} />
              <Tooltip isAnimationActive={false} cursor={{ stroke: 'var(--dim)' }} wrapperStyle={{ zIndex: 10 }}
                contentStyle={{ background: 'var(--panel)', border: '1px solid var(--line)', fontSize: 12, padding: '4px 8px' }}
                itemStyle={{ color: 'var(--ink)', padding: 0 }}
                labelFormatter={(v) => `After ${Number(v).toFixed(1)} years`}
                formatter={(v, name) => [show(v as number, info.unit), name]} />
              <Line dataKey="a" name={names[0]} stroke="var(--world-0)" strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line dataKey="b" name={names[1]} stroke="var(--world-1)" strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </figure>
  )
})
