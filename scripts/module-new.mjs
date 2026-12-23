import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { departmentNames } from '../packages/core/src/index.ts'

const [id, department, title, ...extra] = process.argv.slice(2)
if (!id || !/^[a-z][a-z0-9-]{1,39}$/.test(id) || /^(con|prn|aux|nul|com\d|lpt\d)$/.test(id)
    || !Object.hasOwn(departmentNames, department) || !title?.trim() || extra.length) {
  console.error('Пример: pnpm module:new anna-stock procurement "Запас в днях"')
  console.error('Отделы:', Object.keys(departmentNames).join(', '))
  process.exit(1)
}
const root = fileURLToPath(new URL('../', import.meta.url))
const server = join(root, 'apps/server/src/modules', id)
const web = join(root, 'apps/web/src/modules', id)
const docs = join(root, 'departments', department, id)
const dirs = [server, web, docs]
if (dirs.some(dir => existsSync(dir))) {
  console.error('Модуль уже существует. Выберите другой ID.')
  process.exit(1)
}
const files = [
  [server, 'index.ts'], [server, 'index.test.ts'],
  [web, 'index.tsx'], [docs, 'README.md'],
].map(([dir, file]) => {
  const source = readFileSync(new URL('./template/' + file + '.tpl', import.meta.url), 'utf8')
  const content = source.replaceAll('__ID__', id).replaceAll('__DEPT__', department)
    .replaceAll('__TITLE__', () => JSON.stringify(title.trim()))
  return { path: join(dir, file), content }
})
for (const dir of dirs) mkdirSync(dir, { recursive: true })
for (const { path, content } of files) writeFileSync(path, content, { flag: 'wx' })
console.log('Готово. Перезапустите pnpm start и откройте http://127.0.0.1:8790/#' + department + '/' + id)
