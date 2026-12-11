import type { ValleyPluginApi } from '@valley/plugin-sdk'

/** Realm files under `folder` (the whole realm for '') that `accept` keeps, sorted by path; waits while the index loads. */
export async function listRealmFiles(api: Pick<ValleyPluginApi, 'index'>, folder: string, accept: (path: string) => boolean, limit = 5000): Promise<string[]> {
  let wake: (() => void) | undefined
  const observation = await api.index.observe({ ...(folder ? { pathPrefix: `${folder.replace(/\/+$/, '')}/` } : {}), fields: [] }, () => wake?.())
  try {
    let page = await observation.read({ limit: 128 })
    for (let waited = 0; page.status === 'loading' && waited < 100; waited++) {
      await new Promise<void>((resolve) => { const timer = setTimeout(resolve, 100); wake = () => { clearTimeout(timer); resolve() } })
      page = await observation.read({ limit: 128 })
    }
    if (page.status !== 'ready') throw new Error(page.error ?? 'The realm index is not ready.')
    const paths = page.entries.map((entry) => entry.relPath).filter(accept)
    while (page.next !== null && paths.length < limit) {
      page = await observation.read({ offset: page.next, limit: 128, ...(page.version ? { version: page.version } : {}) })
      paths.push(...page.entries.map((entry) => entry.relPath).filter(accept))
    }
    return paths.slice(0, limit).sort((left, right) => left.localeCompare(right))
  } finally { await observation.dispose().catch(() => {}) }
}
