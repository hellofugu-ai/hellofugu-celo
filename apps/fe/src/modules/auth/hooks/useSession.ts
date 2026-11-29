"use client"

import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { useRouter } from "next/navigation"
import { useConfig } from "wagmi"
import { connect, disconnect, getAccount, signMessage } from "wagmi/actions"
import { injected } from "wagmi/connectors"
import { createSiweMessage } from "viem/siwe"
import { mindKeys, sessionKey } from "@/lib/queryKeys"
import { ApiError } from "@/lib/api"
import { readPref, writePref } from "@/lib/storage"
import { authApi, type SessionUser } from "@/modules/auth/api"
import { rememberLeftMinds } from "@/modules/auth/data/leftMinds"

export { sessionKey } from "@/lib/queryKeys"

/** The backend session (`hf_session` cookie): the user, or `null` when signed out. */
export function useSession() {
  return useQuery<SessionUser | null>({
    queryKey: sessionKey,
    queryFn: async () => {
      try {
        return (await authApi.me()).user
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null
        throw err
      }
    },
    retry: false,
    staleTime: 5 * 60_000,
  })
}

/** Whether this session is a try-out (no wallet; owner actions are locked, T1.4). */
export const useIsTryOut = () => Boolean(useSession().data?.demo)

/**
 * Sign in with Ethereum (EIP-4361): connect the browser wallet (MetaMask, Rabby, MiniPay…), get a one-time challenge,
 * sign the SIWE message for our domain and chain, then log in. The backend checks the signature (smart wallets too)
 * and sets the cookie.
 */
export function useSignIn() {
  const config = useConfig()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async () => {
      let account = getAccount(config)
      if (!account.address) {
        await connect(config, { connector: injected() })
        account = getAccount(config)
      }
      if (!account.address) throw new Error("no_wallet_account")
      const challenge = await authApi.challenge()
      const message = createSiweMessage({
        address: account.address,
        chainId: challenge.chainId,
        domain: challenge.domain,
        nonce: challenge.nonce,
        uri: challenge.uri,
        version: challenge.version,
        statement: challenge.statement,
        issuedAt: new Date(),
        expirationTime: new Date(Date.now() + 5 * 60_000),
      })
      const signature = await signMessage(config, { account: account.address, message })
      const { user } = await authApi.login({ message, signature })
      return user
    },
    onSuccess: (user) => {
      rememberAccount(user.address)
      // A wallet login can replace a try-out's session (sign-in page, T1.4): drop what was
      // cached for it, so its (empty) Mind list doesn't send the new account to Choose a Mind.
      queryClient.clear()
      queryClient.setQueryData(sessionKey, user)
    },
  })
}

/** Try without a wallet (T1.1): a fresh try-out user and its cookie. */
export function useDemoSignIn() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async () => (await authApi.demo()).user,
    onSuccess: (user) => queryClient.setQueryData(sessionKey, user),
  })
}

// "Welcome back" (L1.4): the last wallet address that signed in on this browser. Only the address,
// which is public; signing in again still asks the wallet.
const LAST_ACCOUNT_KEY = "hellofugu.lastAccount"

// Storage can be blocked; the sign-in screen then shows the first-visit version.
export const rememberAccount = (accountId: string) => writePref(LAST_ACCOUNT_KEY, accountId)
export const lastAccount = () => readPref(LAST_ACCOUNT_KEY)

/**
 * Leave a try-out for a real wallet (T1.3, T1.4, T1.5): end the try-out session and go back to
 * sign-in. Nothing from the try-out carries over.
 */
export function useLeaveTryOut() {
  const signOut = useSignOut()
  const router = useRouter()
  return () => signOut.mutate(undefined, { onSettled: () => router.replace("/") })
}

/**
 * "Connect a wallet" from a try-out (T1.4): opens the wallet right away, in the same click. A wallet
 * login replaces the try-out's session cookie (`POST /auth/login` sets a new one), so there is no
 * sign-out first. Then a full reload to `/`, which opens the account's newest Mind, so nothing
 * cached from the try-out is shown.
 */
export function useSwitchToWallet() {
  const signIn = useSignIn()
  const queryClient = useQueryClient()
  return {
    start: () => {
      // Read before the login: the cache still holds the try-out's Minds.
      const ids = cachedMindIds(queryClient)
      signIn.mutate(
        undefined,
        {
          onSuccess: () => {
            rememberLeftMinds(ids)
            window.location.replace("/")
          },
        }
      )
    },
    // Stays pending through the reload, so the button keeps saying "Waiting for your wallet".
    isPending: signIn.isPending || signIn.isSuccess,
    error: signIn.error,
    reset: signIn.reset,
  }
}

/** End the backend session, disconnect the wallet, and drop every cached response. */
export function useSignOut() {
  const config = useConfig()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async () => {
      await authApi.logout().catch(() => undefined) // signed out either way
      await disconnect(config).catch(() => undefined)
    },
    onSettled: () => {
      rememberLeftMinds(cachedMindIds(queryClient))
      queryClient.clear()
      queryClient.setQueryData(sessionKey, null)
    },
  })
}

/** Short, plain reasons for a failed sign-in (wallet closed, nonce expired, wrong key...). */
export function signInErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === "invalid_nonce") return "The sign-in request expired. Please try again."
    if (err.code === "invalid_signature") return "The wallet's signature was not accepted. Please try again with the same wallet."
    if (err.code === "invalid_message") return "The sign-in message was for another site or network. Please try again."
    if (err.code === "bad_origin") return "Sign-in is not allowed from this web address."
    return "Could not reach HelloFugu. Please try again."
  }
  if (err instanceof Error && /no_wallet_account|Provider not found|ConnectorNotFound/i.test(err.message)) return "No browser wallet found. Install MetaMask, Rabby or open this page in MiniPay, then try again."
  return "The wallet did not sign the request."
}

/** The Mind ids the cache holds for the session that is ending. */
function cachedMindIds(queryClient: QueryClient): string[] {
  return (queryClient.getQueryData<{ mindId: string }[]>(mindKeys.all) ?? []).map((m) => m.mindId)
}
