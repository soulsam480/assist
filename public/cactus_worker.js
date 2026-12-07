// @ts-check
const scope = globalThis

/**  @type {CactusModule | null} */
let _engine = null
/** @type {import('./cactus.d.ts').CactusASR | null} */
let asr = null

let isLoadingRuntime = false
let capacity = 1 << 18
let hasSpeechLoaded = false

/**
 * @type {number}
 */
let output

function engine() {
    if (_engine === null) {
        throw new Error('Engine not initialized')
    }

    return _engine
}

/**
 * @param {MessageEvent} event
 */
async function handle(event) {
    const { data } = event

    switch (data.type) {
        case 'init': {
            if (isLoadingRuntime || _engine) {
                return true
            }

            isLoadingRuntime = true

            _engine = await createCactusRuntime()

            isLoadingRuntime = false

            output = engine()._malloc(capacity)

            if (!output) {
                throw new Error('Insufficient memory')
            }

            asr = createASR(engine())

            return true
        }

        case 'load_speech': {
            if (hasSpeechLoaded) {
                return false
            }

            await loadModel(engine(), 'akshar-v4')
            hasSpeechLoaded = true

            return true
        }

        case 'transcribe': {
            if (!hasSpeechLoaded || !asr) {
                throw new Error('Speech not loaded')
            }

            const pcm = data.data.pcm

            return asr.transcribe(pcm, { language: 'en' })
        }

        default:
            throw new Error('No handler for :' + String(data.type))
    }
}

scope.addEventListener('message', async event => {
    try {
        const outcome = await handle(event)

        scope.postMessage({
            type: event.data.type,
            ok: true,
            data: outcome
        })
    } catch (error) {
        scope.postMessage({
            type: event.data.type,
            ok: false,
            data: { message: error?.message }
        })
    }
})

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

/**
 * @param {CactusModule} engine
 * @param {"whistle"|"neddle" | "akshar-v4"} model
 */
async function loadModel(engine, model) {
    const response = await fetch(`vendor/cactus/${model}.cact`)

    if (!response.ok) {
        throw new Error(`Failed to download model: ${model}`)
    }

    const bytes = new Uint8Array(await response.arrayBuffer())

    const pointer = engine._malloc(bytes.length)

    if (!pointer) {
        throw new Error('The model exceeds available browser memory')
    }

    engine.HEAPU8.set(bytes, pointer)

    if (engine._cactus_load(pointer, BigInt(bytes.length)) < 0) {
        engine._free(pointer)
        throw new Error('The model could not be loaded')
    }

    fetch(`vendor/cactus/${model}.config.json`, { cache: 'no-store' })
}

/**
 * @param {CactusModule} engine
 * @returns {import('./cactus.d.ts').CactusASR}
 */
function createASR(engine) {
    const transcribe = engine.cwrap('cactus_transcribe', 'number', [
        'number',
        'number',
        'string',
        'string',
        'number',
        'number',
        'number'
    ])

    return {
        transcribe(pcm, options = {}) {
            const capacity = 32768
            const pcmPtr = engine._malloc(pcm.length * 4)
            const outPtr = engine._malloc(capacity)

            try {
                engine.HEAPU8.set(
                    new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength),
                    pcmPtr
                )

                const result = transcribe(
                    pcmPtr,
                    pcm.length,
                    options.language ?? 'en',
                    options.keywords ?? '',
                    options.wordTimestamps ? 1 : 0,
                    outPtr,
                    capacity
                )

                if (result < 0) {
                    throw new Error(
                        engine.UTF8ToString(engine._cactus_last_error())
                    )
                }

                return engine.UTF8ToString(outPtr)
            } finally {
                engine._free(pcmPtr)
                engine._free(outPtr)
            }
        }
    }
}
