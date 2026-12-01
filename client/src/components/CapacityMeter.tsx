export function CapacityMeter({
  occupied,
  capacity,
}: {
  occupied: number;
  capacity: number;
}) {
  const safeCapacity = Math.max(capacity, 1);
  const ratio = Math.min(100, Math.round((occupied / safeCapacity) * 100));
  const isFull = occupied >= capacity;

  return (
    <div className="capacity-meter">
      <div className="capacity-meter-header">
        <span>
          {occupied} / {capacity} seats
        </span>
        {isFull && <span className="capacity-full-tag">Full</span>}
      </div>
      <div className="capacity-track" aria-hidden="true">
        <div
          className={`capacity-fill ${isFull ? 'capacity-fill-full' : ''}`}
          style={{ width: `${ratio}%` }}
        />
      </div>
    </div>
  );
}
