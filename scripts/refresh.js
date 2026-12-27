import { refresh } from '../src/refresh.js'

const { updated, errors, complete } = await refresh(process.env.DATA_DIR ?? 'data')
for (const { id, message } of errors) console.error(id, message)
console.log('Updated', updated.length, 'manuals.', complete ? 'Catalogue ready.' : 'Catalogue incomplete.')
if (errors.length || !complete) process.exitCode = 1
