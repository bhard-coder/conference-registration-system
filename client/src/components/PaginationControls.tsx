import type { PaginationMeta } from '../types/domain';

export function PaginationControls({
  pagination,
  onPageChange,
}: {
  pagination: PaginationMeta;
  onPageChange: (nextPage: number) => void;
}) {
  const { page, totalPages, totalItems } = pagination;
  const safeTotalPages = Math.max(totalPages, 1);

  return (
    <div className="pagination-controls">
      <span className="pagination-summary">
        Page {page} of {safeTotalPages} ({totalItems} total)
      </span>
      <div className="pagination-buttons">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          Previous
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={page >= safeTotalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  );
}
