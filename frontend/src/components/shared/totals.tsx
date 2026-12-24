type TotalsProps = { rows: [string, string][]; total: [string, string] };

/** Amounts below each other, with the sum of them at the end. */
export function Totals({ rows, total }: TotalsProps) {
  return (
    <dl className="space-y-2 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-4">
          <dt className="text-muted">{label}</dt>
          <dd className="numeric">{value}</dd>
        </div>
      ))}
      <div className="flex justify-between gap-4 border-t border-border pt-2 text-base font-semibold">
        <dt>{total[0]}</dt>
        <dd className="numeric">{total[1]}</dd>
      </div>
    </dl>
  );
}
