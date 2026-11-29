import { afterEach, describe, expect, it, vi } from "vitest"
import { api, ApiError } from "@/lib/api"
import { authApi } from "@/modules/auth/api"

afterEach(() => vi.unstubAllGlobals())

function stubFetch(status: number, body?: unknown) {
  const fetchMock = vi.fn(async () =>
    body === undefined ? new Response(null, { status }) : Response.json(body, { status })
  )
  vi.stubGlobal("fetch", fetchMock)
  return fetchMock
}

describe("api", () => {
  it("calls our own origin with the session cookie and a JSON body", async () => {
    const fetchMock = stubFetch(200, { user: { id: "u1", address: "0x1111111111111111111111111111111111111111" } })
    await authApi.login({ message: "siwe message", signature: "0xsig" })
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/auth/login", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "siwe message", signature: "0xsig" }),
    })
  })

  it("turns { error, ...details } into an ApiError", async () => {
    stubFetch(403, { error: "demo_not_allowed", action: "connect_wallet" })
    const err = await api("/minds/m1/wallet", { method: "POST" }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ status: 403, code: "demo_not_allowed", details: { action: "connect_wallet" } })
  })

  it("returns undefined for 204 (logout)", async () => {
    stubFetch(204)
    await expect(authApi.logout()).resolves.toBeUndefined()
  })

  it("reports a non-JSON failure (proxy down) as request_failed", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Internal Server Error", { status: 500 })))
    await expect(authApi.me()).rejects.toMatchObject({ status: 500, code: "request_failed" })
  })
})

describe("API base", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it("calls the hosted API directly when NEXT_PUBLIC_API_URL is set", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api-hellofugu.jameshub.fun/")
    vi.resetModules()
    const { authApi: hosted } = await import("@/modules/auth/api")
    const fetchMock = stubFetch(401, { error: "unauthorized" })
    await hosted.me().catch(() => undefined)
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api-hellofugu.jameshub.fun/v1/me")
  })
})
