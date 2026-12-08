import { copyFile, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const from = join(root, 'node_modules', '@litertjs', 'core', 'wasm')
const to = join(root, 'public', 'signbridge', 'vendor', 'litert', 'wasm')

await mkdir(to, { recursive: true })
for (const file of [
  'litert_wasm_internal.js',
  'litert_wasm_internal.wasm',
  'litert_wasm_compat_internal.js',
  'litert_wasm_compat_internal.wasm',
]) {
  await copyFile(join(from, file), join(to, file))
}
console.log('Copied standard and compatibility LiteRT.js WASM runtimes.')
