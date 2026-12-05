import type { ObStatus } from '../lib/types';
import { STATUS_LABEL, daysFrom, fmtDate, isDone } from '../lib/format';

// Shared pieces come from the Integrata UI kit; ComplyDesk's own (status badge, due date) are below.
export { Modal, Alert, Empty, Spinner, Badge, Button } from '@integrata/ui';

const STATUS_CLASS: Record<ObStatus, string> = { OPEN: 'badge-invited', IN_PROGRESS: 'badge-under_review', FILED: 'badge-approved', NOT_APPLICABLE: '' };
export const StatusBadge = ({ status }: { status: ObStatus }) => <span className={`badge ${STATUS_CLASS[status]}`}>{STATUS_LABEL[status]}</span>;

/** A due date with how far away it is: red when overdue, amber within a week. */
export function DueDate({ date, status, provisional }: { date: string; status: ObStatus; provisional?: boolean }) {
  const d = daysFrom(date);
  const hint = isDone(status) ? null : d < 0 ? <span className="overdue">{-d} day{d === -1 ? '' : 's'} late</span>
    : d === 0 ? <span className="warn-text">Today</span> : d <= 7 ? <span className="warn-text">in {d} day{d === 1 ? '' : 's'}</span> : <span className="muted">in {d} days</span>;
  return (
    <span className="nowrap">
      {fmtDate(date)}{provisional && <span className="badge sm" title="Estimated until the AGM / meeting date is recorded">est.</span>}
      {hint && <span className="block small">{hint}</span>}
    </span>
  );
}
