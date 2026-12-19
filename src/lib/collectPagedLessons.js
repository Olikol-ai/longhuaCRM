export const LESSON_PAGE_SIZE = 500;

/**
 * Collect every lesson page. Deduplicates by id.
 * If the server ignores limit and returns more than pageSize rows, keep that full list.
 * If a later page adds nothing new, fall back to an unpaged fetch.
 */
export async function collectPagedLessons(
  fetchPage,
  fetchUnpaged,
  pageSize = LESSON_PAGE_SIZE,
) {
  const size = Number(pageSize) > 0 ? Number(pageSize) : LESSON_PAGE_SIZE;
  const seen = new Set();
  const rows = [];
  let offset = 0;
  const maxPages = 10000;

  for (let page = 0; page < maxPages; page += 1) {
    const list = await fetchPage(size, offset);
    const items = Array.isArray(list) ? list : [];
    if (items.length > size) {
      return items;
    }

    let added = 0;
    for (const row of items) {
      const id = row?.id;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      rows.push(row);
      added += 1;
    }

    if (items.length < size) {
      return rows;
    }
    if (added === 0) {
      const full = await fetchUnpaged();
      return Array.isArray(full) ? full : rows;
    }
    offset += size;
  }

  throw new Error('Lesson list pagination exceeded safety limit');
}
