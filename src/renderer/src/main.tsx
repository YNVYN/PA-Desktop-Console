import type { JSX } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles.css'

function Root(): JSX.Element {
  return <App />
}

const container = document.getElementById('root')
if (!container) {
  throw new Error('Root container not found')
}

createRoot(container).render(<Root />)
