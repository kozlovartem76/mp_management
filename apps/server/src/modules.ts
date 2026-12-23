import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { departmentNames, type ModuleInfo } from '@mp/core'
import type { FastifyInstance } from 'fastify'
import type { Pool } from 'pg'

export type CourseModule = Omit<ModuleInfo, 'id'> & {
  register: (api: FastifyInstance, db: Pool) => Promise<void>
}

export const modulesDir = fileURLToPath(new URL('./modules/', import.meta.url))

export async function loadModules() {
  const modules: (CourseModule & { id: string })[] = []
  if (!existsSync(modulesDir)) return modules
  const dirs = readdirSync(modulesDir, { withFileTypes: true })
  for (const id of dirs.filter(d => d.isDirectory()).map(d => d.name).sort()) {
    if (!/^[a-z][a-z0-9-]{1,39}$/.test(id)) throw new Error('Некорректный ID модуля: ' + id)
    const file = pathToFileURL(join(modulesDir, id, 'index.ts'))
    const mod: CourseModule = (await import(file.href)).default
    if (!mod?.title?.trim() || !Object.hasOwn(departmentNames, mod.department) ||
        typeof mod.register !== 'function') throw new Error('Проверьте модуль ' + id)
    modules.push({ ...mod, id })
  }
  return modules
}
