import { beforeEach, expect, it, vi } from "vitest";
import { forgetDeletedBrowserSession } from "./browser";

const { getSession, signOut } = vi.hoisted(() => ({ getSession: vi.fn(), signOut: vi.fn() }));
vi.mock("../supabase/client", () => ({ createClient: () => ({ auth: { getSession, signOut } }) }));

const session = (id: string | null) => ({ error: null, data: { session: id ? { user: { id } } : null } });

beforeEach(() => {
  getSession.mockReset();
  signOut.mockReset();
});

it("leaves a switched session alone", async () => {
  getSession.mockResolvedValue(session("another-user"));
  await expect(forgetDeletedBrowserSession("deleted-user")).resolves.toBe(true);
  expect(signOut).not.toHaveBeenCalled();
});

it("checks whether local sign-out cleared the deleted session even when revocation fails", async () => {
  getSession.mockResolvedValueOnce(session("deleted-user")).mockResolvedValueOnce(session(null));
  signOut.mockResolvedValue({ error: { status: 503 } });
  await expect(forgetDeletedBrowserSession("deleted-user")).resolves.toBe(true);
  expect(signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
});

it("keeps recovery available if the deleted account is still stored", async () => {
  getSession.mockResolvedValue(session("deleted-user"));
  await expect(forgetDeletedBrowserSession("deleted-user")).resolves.toBe(false);
});
