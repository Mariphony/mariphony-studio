export async function readError(response: Response): Promise<string> {
  let message = `Request failed (${response.status})`
  try {
    const body: unknown = await response.json()
    if (typeof body === 'object' && body !== null && 'detail' in body) {
      const detail = (body as { detail: unknown }).detail
      message =
        typeof detail === 'string'
          ? detail
          : Array.isArray(detail)
            ? detail
                .map((item) =>
                  typeof item === 'object' && item !== null && 'msg' in item
                    ? String((item as { msg: unknown }).msg)
                    : JSON.stringify(item),
                )
                .join('; ')
            : JSON.stringify(detail)
    }
  } catch {
    message = `${message}: ${response.statusText}`
  }
  return message
}

async function parseResponse<T>(response: Response): Promise<T> {
  if (!response.ok) throw new Error(await readError(response))
  return (await response.json()) as T
}

export async function getJson<T>(baseUrl: string, path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`, { signal })
  return parseResponse<T>(response)
}

export async function postJson<T>(
  baseUrl: string,
  path: string,
  payload: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  })
  return parseResponse<T>(response)
}

export async function probeHealth(baseUrl: string, timeoutMs = 2500): Promise<boolean> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(`${baseUrl}/health`, { signal: controller.signal })
    return response.ok
  } catch {
    return false
  } finally {
    window.clearTimeout(timer)
  }
}
