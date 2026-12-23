import type { Provider } from '@mp/core'

const endpoints = {
  wb: 'https://common-api.wildberries.ru/ping',
  justgenit: 'https://justgenit.com/v1/models',
}

export function accepts(provider: Provider, key: string) {
  // Avoid disclosing a key to the wrong service when the two fields are mixed up.
  return provider === 'wb'
    ? /^[\w-]+\.[\w-]+\.[\w-]+$/.test(key) && !key.startsWith('sk-')
    : /^sk-[A-Za-z0-9._-]+$/.test(key)
}

export async function verify(provider: Provider, key: string, send = fetch): Promise<string | null> {
  try {
    const response = await send(endpoints[provider], {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(10_000),
      headers: { Accept: 'application/json', Authorization: provider === 'wb' ? key : 'Bearer ' + key },
    })
    if (!response.ok) {
      await response.body?.cancel()
      if (response.status === 401) return 'Ключ отклонён. Проверьте, что он скопирован полностью и срок его действия не истёк.'
      if (response.status === 403) return 'Сервис отказал в доступе. Проверьте разрешения ключа.'
      if (response.status === 429) return 'Слишком много проверок. Подождите минуту и попробуйте снова.'
      return 'Сервис временно недоступен. Повторите проверку позже.'
    }
    const result = await response.json() as { Status?: string; data?: unknown[]; error?: unknown }
    const valid = provider === 'wb' ? result?.Status === 'OK' : Array.isArray(result?.data)
    if (!valid || result.error) return 'Сервис не подтвердил подключение. Проверьте ключ и повторите попытку.'
    if (provider === 'justgenit' && !result.data?.length) return 'Нет доступных моделей. Проверьте ограничения ключа в JustGenIt.'
    return null
  } catch {
    // Never log or relay upstream bodies or exception messages.
    return 'Не удалось получить ответ сервиса. Проверьте подключение к интернету и повторите попытку.'
  }
}
