import { createContext } from 'react'
import type { ReactNode } from 'react'

/**
 * Extra native page-header actions supplied by the native bulk-import provider.
 * Native configuration pages consume this through `PageHeader`, keeping the
 * import entry point consistent without each page knowing about the importer.
 */
export interface NativeBulkImportHeaderActions {
  actions: ReactNode
}

export const NativeBulkImportHeaderContext = createContext<NativeBulkImportHeaderActions | null>(null)
