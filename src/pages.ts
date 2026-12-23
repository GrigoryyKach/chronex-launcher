// The library's page numbers. Pure, so it is tested in tests/pages.test.ts.

/** Rows of covers on one page. */
export const ROWS = 5;

/** Page numbers from 1, 0 for an ellipsis. Always seven slots once there are more than seven pages, so nothing jumps. */
export function pageSlots(page: number, pages: number): number[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  if (page <= 4) return [1, 2, 3, 4, 5, 0, pages];
  if (page >= pages - 3) return [1, 0, pages - 4, pages - 3, pages - 2, pages - 1, pages];
  return [1, 0, page - 1, page, page + 1, 0, pages];
}
