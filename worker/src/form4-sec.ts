/**
 * Thin, polite HTTP client for SEC EDGAR public endpoints (Cloudflare Workers compatible).
 */
export const DEFAULT_USER_AGENT = "Form4InsiderTradesAPI/1.0 (RapidAPI; contact: dzq1007650105@gmail.com)";

export interface SearchHit {
  accessionNumber: string;
  fileName: string;
  cik: string;
  ciks: string[];
  form: string;
  fileDate: string;
  displayName: string;
  bizStates: string[];
  bizLocation: string | null;
  incStates: string[];
}

export interface SearchPage {
  total: number;
  totalRelation: string;
  hits: SearchHit[];
}

export class NotFoundError extends Error {}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class SecClient {
  private lastRequestAt = 0;
  private chain: Promise<void> = Promise.resolve();

  constructor(
    private readonly userAgent: string = DEFAULT_USER_AGENT,
    private readonly minIntervalMs = 110,
    private readonly maxRetries = 2,
  ) {}

  private throttle(): Promise<void> {
    const next = this.chain.then(async () => {
      const wait = this.lastRequestAt + this.minIntervalMs - Date.now();
      if (wait > 0) await sleep(wait);
      this.lastRequestAt = Date.now();
    });
    this.chain = next.catch(() => undefined);
    return next;
  }

  async getText(url: string): Promise<string> {
    let attempt = 0;
    for (;;) {
      await this.throttle();
      let res: Response;
      try {
        res = await fetch(url, {
          headers: {
            "User-Agent": this.userAgent,
            Accept: "application/json, text/xml, application/xml, */*",
          },
          signal: AbortSignal.timeout(20_000),
        });
      } catch (err) {
        if (attempt++ < this.maxRetries) {
          await sleep(400 * 2 ** attempt);
          continue;
        }
        throw err;
      }
      if (res.ok) return res.text();
      if (res.status === 404) throw new NotFoundError(url);
      const retryable = res.status === 429 || res.status >= 500;
      if (retryable && attempt++ < this.maxRetries) {
        await sleep(500 * 2 ** attempt);
        continue;
      }
      throw new Error(`SEC EDGAR request failed: HTTP ${res.status} for ${url}`);
    }
  }

  async searchForm4(params: {
    q?: string;
    forms?: string;
    startDate?: string;
    endDate?: string;
    from?: number;
    ciks?: string[];
  }): Promise<SearchPage> {
    const qs = new URLSearchParams();
    qs.set("q", params.q ?? "");
    qs.set("forms", params.forms ?? "4,4/A");
    if (params.startDate && params.endDate) {
      qs.set("dateRange", "custom");
      qs.set("startdt", params.startDate);
      qs.set("enddt", params.endDate);
    }
    if (params.from && params.from > 0) qs.set("from", String(params.from));
    if (params.ciks?.length) qs.set("ciks", params.ciks.join(","));
    const url = `https://efts.sec.gov/LATEST/search-index?${qs.toString()}`;
    const body = await this.getText(url);
    let json: any;
    try {
      json = JSON.parse(body);
    } catch {
      throw new Error("SEC EFTS returned a non-JSON response.");
    }
    const hitsRaw: any[] = json?.hits?.hits ?? [];
    const hits: SearchHit[] = [];
    for (const h of hitsRaw) {
      const id: string = h?._id ?? "";
      const [accessionNumber, fileName] = id.split(":");
      const src = h?._source ?? {};
      if (!accessionNumber || !fileName || !Array.isArray(src?.ciks) || !src.ciks.length) continue;
      if (!fileName.toLowerCase().endsWith(".xml")) continue;
      hits.push({
        accessionNumber,
        fileName,
        cik: String(src.ciks[src.ciks.length - 1]),
        ciks: src.ciks.map((c: unknown) => String(c)),
        form: String(src.form ?? src.file_type ?? ""),
        fileDate: String(src.file_date ?? ""),
        displayName: Array.isArray(src.display_names) ? src.display_names.join(" | ") : "",
        bizStates: Array.isArray(src.biz_states) ? src.biz_states : [],
        bizLocation: src.biz_locations?.[0] ?? null,
        incStates: Array.isArray(src.inc_states) ? src.inc_states : [],
      });
    }
    return {
      total: Number(json?.hits?.total?.value ?? 0),
      totalRelation: String(json?.hits?.total?.relation ?? "eq"),
      hits,
    };
  }

  static filingXmlUrl(hit: SearchHit): string {
    const cikNum = String(Number(hit.cik));
    return `https://www.sec.gov/Archives/edgar/data/${cikNum}/${hit.accessionNumber.replace(/-/g, "")}/${hit.fileName}`;
  }

  static filingIndexUrl(hit: Pick<SearchHit, "cik" | "accessionNumber">): string {
    const cikNum = String(Number(hit.cik));
    return `https://www.sec.gov/Archives/edgar/data/${cikNum}/${hit.accessionNumber.replace(/-/g, "")}/${hit.accessionNumber}-index.htm`;
  }
}
