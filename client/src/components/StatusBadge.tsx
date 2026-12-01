import type { RegistrationStatus } from '../types/domain';

const STATUS_LABELS: Record<RegistrationStatus, string> = {
  RESERVED: 'Reserved',
  CONFIRMED: 'Confirmed',
  CHECKED_IN: 'Checked In',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Expired',
};

export function StatusBadge({ status }: { status: RegistrationStatus }) {
  return (
    <span className={`status-badge status-${status.toLowerCase()}`}>
      {STATUS_LABELS[status]}
    </span>
  );
}
