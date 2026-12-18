export interface PaginationResult {
  current: number;
  total: number;
  items: number[];
  prev?: number;
  next?: number;
}

/** Classic Typecho Box pagination: splitPage numbers around the current page. */
export function buildPagination(current: number, total: number, splitPage = 3): PaginationResult {
  if (total < 1) return { current: 1,    total: 0, items: [] };
  const safeCurrent = Math.max(1, Math.min(current, total));
  const items: number[] = [];
  for (let page = 1; page <= total; page += 1) {
    if (
      page === 1 ||
      page === total ||
      (page >= safeCurrent - splitPage && page <= safeCurrent + splitPage)
    ) {
      items.push(page);
    }
  }
  return {
    current: safeCurrent,
    total,
    items,
    prev: safeCurrent > 1 ? safeCurrent - 1 : undefined,
    next: safeCurrent < total ? safeCurrent + 1 : undefined,
  };
}
