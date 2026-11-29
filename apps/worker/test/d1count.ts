/**
 * A D1 binding that counts round trips (TG_006b, D94): every `first`, `all`, `run`, `raw` and `exec` is one round trip and so is one `batch`
 * whatever its size. It also counts the queries of the auth library, which uses the same binding. Pass `binding` as a `vars` override of a request.
 */
export class CountingD1 {
  trips = 0;
  constructor(private readonly inner: D1Database) {}

  /** the binding to put in place of env.DB */
  get binding(): D1Database {
    return this as unknown as D1Database;
  }

  reset(): number {
    const n = this.trips;
    this.trips = 0;
    return n;
  }

  prepare(sql: string): Statement {
    return new Statement(this, this.inner.prepare(sql));
  }

  async batch<T>(statements: Statement[]): Promise<D1Result<T>[]> {
    this.trips++;
    return this.inner.batch<T>(statements.map((s) => s.inner));
  }

  async exec(sql: string): Promise<D1ExecResult> {
    this.trips++;
    return this.inner.exec(sql);
  }
}

export class Statement {
  constructor(private readonly owner: CountingD1, readonly inner: D1PreparedStatement) {}
  bind(...values: unknown[]): Statement {
    return new Statement(this.owner, this.inner.bind(...values));
  }
  first<T = unknown>(column?: string): Promise<T | null> {
    this.owner.trips++;
    return (column === undefined ? this.inner.first<T>() : this.inner.first<T>(column)) as Promise<T | null>;
  }
  all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    this.owner.trips++;
    return this.inner.all<T>();
  }
  run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    this.owner.trips++;
    return this.inner.run<T>();
  }
  raw<T = unknown[]>(options?: { columnNames?: boolean }): Promise<T[]> {
    this.owner.trips++;
    return (this.inner.raw as (o?: unknown) => Promise<T[]>)(options);
  }
}
