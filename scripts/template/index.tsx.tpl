import { useEffect, useState } from 'react'

export default function Report() {
  const [units, setUnits] = useState<number>()
  const [error, setError] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      const response = await fetch('/api/v1/modules/__ID__/summary', { signal: controller.signal })
      if (!response.ok) throw new Error('Ошибка загрузки')
      const data: { units: number } = await response.json()
      setUnits(data.units)
    }
    load().catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [])
  if (error) return <p role="alert">Не удалось загрузить продажи. Проверьте подключение к серверу.</p>
  if (units === undefined) return <p>Загружаем продажи…</p>
  return <p>Продано за весь период во всех магазинах — {units} шт.</p>
}
