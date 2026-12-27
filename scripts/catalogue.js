import { catalogue } from '../src/catalogue.js'
import { createResolver } from '../src/resolve.js'

const resolve = createResolver()
for (const manual of catalogue) {
  try {
    console.log(JSON.stringify(await resolve(manual)))
  } catch (error) {
    console.error(manual.id, error.message, error.cause?.message ?? '')
    process.exitCode = 1
  }
}
