import { Skeleton } from '@components/feedback/Skeleton/Skeleton';

/** Table-shaped placeholder shown while a history table loads: the real headers, grey bars instead of rows. */
export function HistorySkeleton({ columns, rows = 6 }) {
  return (
    <div className="cr-history-scroll" role="status" aria-busy="true" aria-label="Loading history">
      <table className="cr-history-table">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }, (_, r) => (
            <tr key={r}>
              {columns.map((c, i) => (
                <td key={c}>
                  <Skeleton width={i === 0 ? 48 : i % 3 === 0 ? '80%' : '60%'} height={14} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
