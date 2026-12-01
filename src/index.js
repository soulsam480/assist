import { MicVAD } from '@ricky0123/vad-web'
import Alpine from 'alpinejs'

const cactusWorker = new Worker(new URL('cactus_worker.js', import.meta.url))

window.Alpine = Alpine

/**
 * @typedef { "loading" | "idle" | "listening" | "speaking" | "transcribing" | "processing" } AppState
 */

Alpine.data('app', () => ({
    /** @type {import('@ricky0123/vad-web').MicVAD | null} */
    vad: null,
    /** @type {AppState} */
    state: 'loading',

    async startCactus() {
        return new Promise(resolve => {
            function onReady({ result }) {
                if (result === 'ready') {
                    resolve('OK')
                    cactusWorker.removeEventListener('message', onReady)
                }
            }

            cactusWorker.addEventListener('message', onReady)
            cactusWorker.postMessage({ type: 'load' })
        })
    },

    async startVad() {
        if (this.vad !== null) {
            throw new Error('VAD already online')
        }

        this.state = 'loading'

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
                this.state = 'idle'
            }
        })

        await Promise.all([this.vad.start()])

        this.state = 'idle'
    }
}))

Alpine.start()
