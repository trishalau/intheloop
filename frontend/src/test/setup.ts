import '@testing-library/jest-dom/vitest'

// jsdom lacks matchMedia / speechSynthesis / permissions used by services.
if (typeof window.matchMedia !== 'function') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }),
  })
}

if (!('speechSynthesis' in window)) {
  Object.defineProperty(window, 'speechSynthesis', {
    writable: true,
    value: {
      getVoices: () => [],
      speak: () => undefined,
      cancel: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    },
  })
}

if (!navigator.permissions) {
  Object.defineProperty(navigator, 'permissions', {
    writable: true,
    value: { query: () => Promise.reject(new Error('unsupported')) },
  })
}
