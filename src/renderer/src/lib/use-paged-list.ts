import { useDeferredValue, useEffect, useMemo, useState } from 'react'

export function usePagedList<T>(items: T[], query: string, pageSize = 50): {
  page: number
  setPage: (page: number) => void
  pageCount: number
  pageItems: T[]
  total: number
} {
  const deferredQuery = useDeferredValue(query)
  const [page, setPage] = useState(1)
  const total = items.length
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const pageItems = useMemo(
    () => items.slice((page - 1) * pageSize, page * pageSize),
    [items, page, pageSize]
  )

  useEffect(() => {
    setPage(1)
  }, [deferredQuery])

  useEffect(() => {
    if (page > pageCount) setPage(pageCount)
  }, [page, pageCount])

  return { page, setPage, pageCount, pageItems, total }
}
