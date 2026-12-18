import '@testing-library/jest-dom/vitest'
import { createElement } from 'react'
import { vi } from 'vitest'
import './src/lib/i18n/index.js'

if (!process.env.VITE_SUPABASE_URL) {
  process.env.VITE_SUPABASE_URL = 'https://mock.supabase.co'
}
if (!process.env.VITE_SUPABASE_ANON_KEY) {
  process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
}

if (typeof window !== 'undefined') {
  window.scrollTo = () => {}
}

// Iconify fetches icon data over the network and updates state on a timer.
// In tests that timer can fire after jsdom is torn down ("window is not
// defined"), so render a plain placeholder instead.
vi.mock('@iconify/react', () => ({
  Icon: ({ icon, ...props }: { icon: string; [key: string]: unknown }) =>
    createElement('span', { 'data-testid': 'icon', 'data-icon': icon, ...props }),
}))
