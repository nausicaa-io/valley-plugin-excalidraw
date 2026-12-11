import type { ValleyPluginApi } from '@valley/plugin-sdk'

export interface RealmFileEntry { relPath: string; mtimeMs: number }

/** Realm files under `folder` (the whole realm for '') that `accept` keeps, with their modification time; waits while the index loads. */
export async function listRealmEntries(api: Pick<ValleyPluginApi, 'index'>, folder: string, accept: (path: string) => boolean, limit = 5000, withTimes = false): Promise<RealmFileEntry[]> {
  let wake: (() => void) | undefined
  const observation = await api.index.observe({ ...(folder ? { pathPrefix: `${folder.replace(/\/+$/, '')}/` } : {}), fields: withTimes ? ['mtimeMs'] : [] }, () => wake?.())
  const keep = (entries: readonly { relPath: string; mtimeMs?: number }[]) => entries.filter((entry) => accept(entry.relPath)).map((entry) => ({ relPath: entry.relPath, mtimeMs: entry.mtimeMs ?? 0 }))
  try {
    let page = await observation.read({ limit: 128 })
    for (let waited = 0; page.status === 'loading' && waited < 100; waited++) {
      await new Promise<void>((resolve) => { const timer = setTimeout(resolve, 100); wake = () => { clearTimeout(timer); resolve() } })
      page = await observation.read({ limit: 128 })
    }
    if (page.status !== 'ready') throw new Error(page.error ?? 'The realm index is not ready.')
    const found = keep(page.entries)
    while (page.next !== null && found.length < limit) {
      page = await observation.read({ offset: page.next, limit: 128, ...(page.version ? { version: page.version } : {}) })
      found.push(...keep(page.entries))
    }
    return found.slice(0, limit).sort((left, right) => left.relPath.localeCompare(right.relPath))
  } finally { await observation.dispose().catch(() => {}) }
}

/** Realm files under `folder` (the whole realm for '') that `accept` keeps, sorted by path; waits while the index loads. */
export async function listRealmFiles(api: Pick<ValleyPluginApi, 'index'>, folder: string, accept: (path: string) => boolean, limit = 5000): Promise<string[]> {
  return (await listRealmEntries(api, folder, accept, limit)).map((entry) => entry.relPath)
}
