const scope = globalThis

async function createCactusRuntime() {
    const [loader, wasmResponse] = await Promise.all([
        fetch('vendor/cactus/cactus.js'),
        fetch('vendor/cactus/cactus.wasm')
    ])

    const scope2 = globalThis
    const url = URL.createObjectURL(
        new Blob([await loader.text()], { type: 'text/javascript' })
    )
    try {
        scope2.importScripts(url)
    } finally {
        URL.revokeObjectURL(url)
    }

    if (wasmResponse.ok) {
        const wasm = await wasmResponse.arrayBuffer()

        return await scope2.createCactus({ wasmBinary: wasm })
    }

    throw new Error('Unable to ')
}

let engine = null
let isLoadingRuntime = false
let capacity = 1 << 18

scope.addEventListener('message', async ({ data }) => {
    switch (data.type) {
        case 'load':
            {
                if (isLoadingRuntime || engine) {
                    return
                }

                isLoadingRuntime = true
                engine = await createCactusRuntime()
                isLoadingRuntime = false

                output = engine._malloc(capacity)
                if (!output) {
                    throw new Error('Insufficient browser memory')
                }

                scope.postMessage({ result: 'ready' })
            }
            break

        default:
            break
    }
})
