import { VisitSession } from '../shared/visit-session';

export type Dimension = 'source' | 'medium' | 'campaign';

export interface FunnelRow {
  /** One value per grouped dimension, in the order asked for. */
  keys: string[];
  visits: number;
  engaged: number;
  /** Visits that ended in at least one ticket order. */
  sales: number;
  /** Visits that clicked through to the call for papers form. */
  cfp: number;
}

/**
 * Like Google Analytics: a visit without UTM tags is credited to the site that linked to it
 * (medium "referral"), or to "(direct)" when nothing did.
 */
export function dimensionValue(session: Partial<VisitSession>, dimension: Dimension) {
  switch (dimension) {
    case 'source':
      return session.utm_source ?? session.referrer ?? '(direct)';
    case 'medium':
      return (
        session.utm_medium ??
        (session.utm_source ? '(not set)' : session.referrer ? 'referral' : '(none)')
      );
    case 'campaign':
      return session.utm_campaign ?? '(none)';
  }
}

/** Funnel counts per group, most visits first, for visits on or after `sinceDay` (YYYY-MM-DD). */
export function funnelRows(
  sessions: Partial<VisitSession>[],
  dimensions: Dimension[],
  sinceDay?: string,
): FunnelRow[] {
  const rows = new Map<string, FunnelRow>();
  for (const session of sessions) {
    if (sinceDay && !(session.day && session.day >= sinceDay)) continue;
    const keys = dimensions.map((dimension) => dimensionValue(session, dimension));
    const id = JSON.stringify(keys);
    const row = rows.get(id) ?? { keys, visits: 0, engaged: 0, sales: 0, cfp: 0 };
    row.visits++;
    if (session.engaged) row.engaged++;
    if (session.orders && Object.keys(session.orders).length) row.sales++;
    if (session.cfp) row.cfp++;
    rows.set(id, row);
  }
  return [...rows.values()].sort(
    (a, b) =>
      b.visits - a.visits || b.sales - a.sales || a.keys.join().localeCompare(b.keys.join()),
  );
}

export function totalRow(rows: FunnelRow[]): FunnelRow {
  return rows.reduce(
    (total, row) => ({
      keys: [],
      visits: total.visits + row.visits,
      engaged: total.engaged + row.engaged,
      sales: total.sales + row.sales,
      cfp: total.cfp + row.cfp,
    }),
    { keys: [], visits: 0, engaged: 0, sales: 0, cfp: 0 },
  );
}

/** A funnel table column: one of the grouped dimensions (by its position) or a number column. */
export type FunnelColumn =
  number | 'visits' | 'engaged' | 'engagedRate' | 'sales' | 'salesRate' | 'cfp' | 'cfpRate';

export interface FunnelSort {
  column: FunnelColumn;
  descending: boolean;
}

/** The order funnelRows returns: most visits first. */
export const DEFAULT_SORT: FunnelSort = { column: 'visits', descending: true };

/** The sort after clicking a column's header: numbers start high to low, names A to Z, and clicking again flips it. */
export function nextSort(current: FunnelSort, column: FunnelColumn): FunnelSort {
  return current.column === column
    ? { column, descending: !current.descending }
    : { column, descending: typeof column !== 'number' };
}

const share = (part: number, whole: number) => (whole ? part / whole : 0);

function columnValue(row: FunnelRow, column: FunnelColumn): number | string {
  switch (column) {
    case 'engagedRate':
      return share(row.engaged, row.visits);
    case 'salesRate':
      return share(row.sales, row.visits);
    case 'cfpRate':
      return share(row.cfp, row.visits);
    default:
      return typeof column === 'number' ? (row.keys[column] ?? '') : row[column];
  }
}

/** A sorted copy of the rows. Rows that tie keep the order they came in (most visits first). */
export function sortRows(rows: FunnelRow[], { column, descending }: FunnelSort): FunnelRow[] {
  const sorted = [...rows].sort((a, b) => {
    const [x, y] = [columnValue(a, column), columnValue(b, column)];
    const order =
      typeof x === 'string'
        ? x.localeCompare(String(y), undefined, { sensitivity: 'base' })
        : x - Number(y);
    return descending ? -order : order;
  });
  return sorted;
}
