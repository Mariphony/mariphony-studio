import { useEffect, useState } from 'react'
import { postJson } from '../lib/api'

interface RequestState<T> {
  data: T | null
  error: string | null
  loading: boolean
  refreshing: boolean
  retry: () => void
}

interface StoredState<T> {
  key: string
  data: T | null
  error: string | null
  loading: boolean
}

export function useDebouncedRequest<T>(
  baseUrl: string,
  path: string | null,
  payload: object,
  delayMs = 220,
): RequestState<T> {
  const payloadKey = JSON.stringify(payload)
  const [retryCount, setRetryCount] = useState(0)
  const requestKey = JSON.stringify([baseUrl, path, payloadKey, retryCount])
  const [stored, setStored] = useState<StoredState<T>>({
    key: '',
    data: null,
    error: null,
    loading: true,
  })

  useEffect(() => {
    if (path === null) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setStored((prev) => ({
        key: requestKey,
        data: prev.data,
        error: null,
        loading: prev.data === null,
      }))
      void postJson<T>(baseUrl, path, JSON.parse(payloadKey) as object, controller.signal)
        .then((data) => setStored({ key: requestKey, data, error: null, loading: false }))
        .catch((cause: unknown) => {
          if (!controller.signal.aborted) {
            setStored((prev) => ({
              key: requestKey,
              data: prev.data,
              error: cause instanceof Error ? cause.message : 'Unexpected API error',
              loading: false,
            }))
          }
        })
    }, delayMs)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [baseUrl, delayMs, path, payloadKey, requestKey])

  const retry = () => setRetryCount((count) => count + 1)
  if (path === null) return { data: null, error: null, loading: false, refreshing: false, retry }
  const current = stored.key === requestKey
  return {
    data: stored.data,
    error: current ? stored.error : null,
    loading: stored.data === null && (!current || stored.loading),
    refreshing: stored.data !== null && (!current || stored.loading),
    retry,
  }
}
