import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const fake = vi.hoisted(() => ({
  config: vi.fn(),
  dataSource: vi.fn(),
  rpc: vi.fn(),
  result: vi.fn(),
}));
vi.mock("@/lib/config", () => ({
  getSupabaseConfig: fake.config,
  getDataSource: fake.dataSource,
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ rpc: fake.rpc }),
}));

describe("public readiness", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    fake.dataSource.mockReturnValue("supabase");
    fake.config.mockReturnValue({ url: "http://127.0.0.1:54321", key: "public-key" });
    fake.rpc.mockReturnValue({ abortSignal: fake.result });
  });

  it("requires a successful database round trip and disables caching", async () => {
    fake.result.mockResolvedValue({ data: true, error: null });
    const response = await GET();
    expect(fake.rpc).toHaveBeenCalledWith("check_database_health");
    expect(fake.result).toHaveBeenCalledWith(expect.any(AbortSignal));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ status: "ok" });
  });

  it("does not expose database errors", async () => {
    fake.result.mockResolvedValue({ data: null, error: { message: "Internal details" } });
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "unavailable" });
  });

  it("does not treat demo data as database readiness", async () => {
    fake.dataSource.mockReturnValue("demo");
    expect((await GET()).status).toBe(503);
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it("fails closed for a configuration error or network timeout", async () => {
    fake.config.mockImplementationOnce(() => { throw new Error("Internal details"); });
    fake.result.mockRejectedValueOnce(new Error("Network timeout"));
    expect((await GET()).status).toBe(503);
    expect((await GET()).status).toBe(503);
  });
});
