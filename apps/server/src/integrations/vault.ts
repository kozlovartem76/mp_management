import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir } from 'node:os'
import type { Provider } from '@mp/core'

function appData() {
  if (process.platform === 'win32') return process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support')
  return process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share')
}

// The local installation key lives outside the repository and PostgreSQL volume.
// Only create it on first successful connect, never during a status check.
export function localVault(directory = join(appData(), 'mp-management')) {
  const path = join(directory, 'integrations.key')
  async function load(create: boolean) {
    if (create) {
      await mkdir(directory, { recursive: true, mode: 0o700 })
      try {
        await writeFile(path, randomBytes(32), { flag: 'wx', mode: 0o600 })
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      }
    }
    const key = await readFile(path)
    if (key.length !== 32) throw new Error('Проверьте локальное хранилище')
    return key
  }

  return {
    async seal(provider: Provider, secret: string) {
      const nonce = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', await load(true), nonce)
      cipher.setAAD(Buffer.from('demo:1:' + provider))
      const data = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()])
      return Buffer.concat([nonce, cipher.getAuthTag(), data])
    },
    async open(provider: Provider, sealed: Buffer) {
      const cipher = createDecipheriv('aes-256-gcm', await load(false), sealed.subarray(0, 12))
      cipher.setAAD(Buffer.from('demo:1:' + provider))
      cipher.setAuthTag(sealed.subarray(12, 28))
      return Buffer.concat([cipher.update(sealed.subarray(28)), cipher.final()]).toString('utf8')
    },
  }
}
