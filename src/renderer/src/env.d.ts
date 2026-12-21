/// <reference types="vite/client" />
import type { PaBridge } from '@shared/bridge'

declare global {
  interface Window {
    pa: PaBridge
  }
}

export {}
