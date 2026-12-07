import { MicVAD } from '@ricky0123/vad-web'
import Alpine from 'alpinejs'

const cactusWorker = new Worker(new URL('cactus_worker.js', import.meta.url))

window.Alpine = Alpine

/**
 * @typedef { "dormant"| "loading" | "loading_failed" | "idle" | "listening" | "speaking" | "transcribing" | "processing" } AppState
 */

Alpine.data('app', () => ({
    /** @type {import('@ricky0123/vad-web').MicVAD | null} */
    vad: null,
    /** @type {AppState} */
    state: 'dormant',

    async start() {
        if (this.state !== 'dormant') {
            throw new Error('Already init')
        }

        this.state = 'loading'

        try {
            await Promise.all([this.startCactus(), this.startVad()])

            this.state = 'idle'
        } catch {
            this.state = 'loading_failed'
        }
    },

    /** @param {Float32Array} audio  */
    async transcribe(audio) {
        console.log(await send('transcribe', { pcm: audio }))
    },

    async startCactus() {
        const { ok, data } = await send('init')
        const resp = await send('load_speech')

        if (!ok || !resp.ok) {
            throw new Error('Failed to init cactus: ' + (data?.message ?? ''))
        }
    },

    async startVad() {
        if (this.vad !== null) {
            throw new Error('VAD already online')
        }

        this.vad = await MicVAD.new({
            model: 'v6',
            onnxWASMBasePath:
                'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/',
            baseAssetPath:
                'https://cdn.jsdelivr.net/npm/@ricky0123/vad-web@0.0.31/dist/',
            additionalAudioConstraints: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
                channelCount: 1
            },
            positiveSpeechThreshold: 0.5,
            negativeSpeechThreshold: 0.35,
            minSpeechFrames: 16,
            redemptionFrames: 6,
            preSpeechPadFrames: 3,
            onSpeechStart: () => {
                this.state = 'listening'
            },
            onSpeechEnd: audio => {
                this.transcribe(audio)
                this.state = 'idle'
            }
        })

        this.vad.start()
    }
}))

Alpine.start()

// ============= UTILS ==============
//

/**
 * Wire shape
 * goes in => { type: string, data: any }
 * comes out => { type: string, data: any, ok: boolean }
 */

/**
 * @param {string} event
 * @param {any} [ payload ]
 * @param {string} [ waitFor ]
 * @returns {Promise<{ ok: boolean, data: any }>}
 */
export async function send(event, payload, waitFor) {
    return new Promise(resolve => {
        /**
         * @param {MessageEvent} workerEvent
         */
        function handle(workerEvent) {
            if (workerEvent.data.type === (waitFor ?? event)) {
                resolve({
                    ok: workerEvent.data.ok,
                    data: workerEvent.data.data
                })

                cactusWorker.removeEventListener('message', handle)
            }
        }

        cactusWorker.addEventListener('message', handle)
        cactusWorker.postMessage({ type: event, data: payload })
    })
}
