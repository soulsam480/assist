// @ts-check

import createCactus from '/vendor/cactus/cactus.mjs'
import {
    KokoroTTS,
    TextSplitterStream
} from 'https://esm.sh/kokoro-js?bundle=false'

const scope = globalThis

// const KOKORO_MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX'

const KOKORO_MODEL_ID = 'viswamaicoe/vachik-bhava-indic-82M'

/**  @type {CactusModule | null} */
let _cactus = null
/** @type {import('./cactus').CactusASR | null} */
let asr = null

/** @type {import('kokoro-js').KokoroTTS |null} */
let _kokoro = null

let isLoadingRuntime = false
let capacity = 1 << 18

// STATE

/**
 * @type {TextSplitterStream | null}
 */
let splitter = null
/**
 * @type {ReturnType<KokoroTTS['stream']> | null}
 */
let stream = null

function cactus() {
    if (_cactus === null) {
        throw new Error('Engine not initialized')
    }

    return _cactus
}

function kokoro() {
    if (_kokoro === null) {
        throw new Error('Kokoro not init')
    }
    return _kokoro
}

/**
 * @param {MessageEvent} event
 */
async function handle(event) {
    const { data } = event

    switch (data.type) {
        case 'init': {
            if (isLoadingRuntime || _cactus) {
                return true
            }

            isLoadingRuntime = true

            await Promise.all([initCactus(), initKokoro()])

            isLoadingRuntime = false

            return true
        }

        case 'transcribe': {
            if (!asr) {
                throw new Error('Speech not loaded')
            }

            const pcm = data.data.pcm

            return asr.transcribe(pcm, { language: 'en' })
        }

        case 'speech_start': {
            if (splitter) {
                throw new Error('cancel stream first')
            }

            splitter = new TextSplitterStream()
            stream = kokoro().stream(splitter, {
                speed: 0.8,
                voice: 'af_bella'
            })

            ;(async () => {
                for await (const { text, phonemes: _, audio } of stream) {
                    scope.postMessage({
                        type: 'speech_output',
                        ok: true,
                        data: { text, result: audio }
                    })
                }
            })()

            return true
        }

        case 'speech_chunk': {
            if (!splitter) {
                throw new Error('no stream')
            }

            const { chunk } = data.data

            if (!chunk) {
                throw new Error('No chunk')
            }

            splitter?.push(chunk)

            return true
        }

        case 'speech_close': {
            splitter?.close()
            splitter = null

            return true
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
        console.log(error)
        scope.postMessage({
            type: event.data.type,
            ok: false,
            data: { message: error?.message }
        })
    }
})

async function initCactus() {
    _cactus = await createCactusRuntime()

    const output = cactus()._malloc(capacity)

    if (!output) {
        throw new Error('Insufficient memory')
    }

    asr = createASR(cactus())
    await loadModel(cactus(), 'akshar-v4')
}

async function initKokoro() {
    _kokoro = await KokoroTTS.from_pretrained(KOKORO_MODEL_ID, {
        dtype: 'fp32',
        device: 'webgpu'
    })
}

// ----

async function createCactusRuntime() {
    const wasmResponse = await fetch('vendor/cactus/cactus.wasm')

    if (wasmResponse.ok) {
        const wasm = await wasmResponse.arrayBuffer()

        return await createCactus({ wasmBinary: wasm })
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
 * @returns {import('./cactus').CactusASR}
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
