/**
 * A D1 binding that adds up the rows read and written that D1 reports for every statement (result metadata, index entries of writes included;
 * the local runtime does not count the index entries of a read) and the round trips, for ALL users of the binding: the routes and the auth
 * library alike (TG_008). Pass `binding` as a `vars` override of a request. `first` and `raw` are answered through `all` so their metadata is seen
 * (the rows are the same).
 */
export class MeteredD1 {
  read = 0;
  written = 0;
  trips = 0;
  /** every distinct statement text that was prepared, with how often (for the query-plan test) */
  readonly sqls = new Map<string, number>();
  constructor(private readonly inner: D1Database) {}

  get binding(): D1Database {
    return this as unknown as D1Database;
  }

  /** the totals since the last reset, and a new start */
  reset(): { read: number; written: number; trips: number } {
    const out = { read: this.read, written: this.written, trips: this.trips };
    this.read = this.written = this.trips = 0;
    return out;
  }

  add(meta: { rows_read?: number; rows_written?: number } | undefined): void {
    this.read += meta?.rows_read ?? 0;
    this.written += meta?.rows_written ?? 0;
  }

  prepare(sql: string): MeteredStatement {
    const text = sql.replace(/\s+/g, " ").trim();
    this.sqls.set(text, (this.sqls.get(text) ?? 0) + 1);
    return new MeteredStatement(this, this.inner.prepare(sql));
  }

  async batch<T>(statements: MeteredStatement[]): Promise<D1Result<T>[]> {
    this.trips++;
    const results = await this.inner.batch<T>(statements.map((s) => s.inner));
    for (const r of results) this.add(r.meta);
    return results;
  }

  async exec(sql: string): Promise<D1ExecResult> {
    this.trips++;
    return this.inner.exec(sql);
  }
}

export class MeteredStatement {
  constructor(private readonly owner: MeteredD1, readonly inner: D1PreparedStatement) {}
  bind(...values: unknown[]): MeteredStatement {
    return new MeteredStatement(this.owner, this.inner.bind(...values));
  }
  private async go<T>(): Promise<D1Result<T>> {
    this.owner.trips++;
    const r = await this.inner.all<T>();
    this.owner.add(r.meta);
    return r;
  }
  async first<T = unknown>(column?: string): Promise<T | null> {
    const row = (await this.go<Record<string, unknown>>()).results[0];
    if (row === undefined) return null;
    return (column === undefined ? row : (row[column] ?? null)) as T;
  }
  all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    return this.go<T>();
  }
  run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    return this.go<T>();
  }
  async raw<T = unknown[]>(options?: { columnNames?: boolean }): Promise<T[]> {
    const rows = (await this.go<Record<string, unknown>>()).results;
    const values = rows.map((r) => Object.values(r)) as unknown as T[];
    return options?.columnNames ? ([Object.keys(rows[0] ?? {}), ...values] as unknown as T[]) : values;
  }
}
