// Browsers can deny access to the storage object itself or reject individual
// writes. The editor and server saves must still work without these hints.
function browserStorage(name: 'localStorage' | 'sessionStorage') {
  function access<T>(operation: (store: Storage) => T) {
    try {
      return operation(window[name])
    } catch {
      return undefined
    }
  }
  return {
    getItem: (key: string) => access((store) => store.getItem(key)),
    setItem: (key: string, value: string) => access((store) => store.setItem(key, value)),
    removeItem: (key: string) => access((store) => store.removeItem(key)),
    keys: () => access((store) => Object.keys(store)) ?? [],
  }
}

export const preferences = browserStorage('localStorage')
export const tabStorage = browserStorage('sessionStorage')
