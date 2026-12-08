// @ts-check

import { MicVAD } from '@ricky0123/vad-web'
import Alpine from 'alpinejs'

import speechWorklet from './speech-worklet.js'

// @ts-expect-error this is fine
window.Alpine = Alpine

/**
 * @typedef { "dormant"| "loading" | "loading_failed" | "idle" | "listening" | "speaking" | "transcribing" | "processing" } AppState
 */

Alpine.data('app', () => ({
    /** @type {import('@ricky0123/vad-web').MicVAD | null} */
    vad: null,
    /** @type {AppState} */
    state: 'dormant',
    /** @type {AudioContext | null} */
    outputAudioContext: null,
    /** @type {AudioWorkletNode | null} */
    outputAudioNode: null,
    /**  @type {Worker|null} */
    worker: null,

    async start() {
        if (this.state !== 'dormant') {
            throw new Error('Already init')
        }

        this.state = 'loading'

        this.worker = new Worker(new URL('speech.worker.js', import.meta.url), {
            type: 'module'
        })

        this.worker.addEventListener('message', this.onWorkerMessage.bind(this))
        this.worker.addEventListener('error', console.log)

        try {
            await Promise.all([
                this.startSpeech(),
                this.startVad(),
                this.startOutputAudio()
            ])

            this.state = 'idle'
        } catch (e) {
            console.log(e)
            this.state = 'loading_failed'
        }
    },

    /** @param {MessageEvent} event */
    onWorkerMessage(event) {
        const { data, type, ok } = event.data ?? {}

        switch (type) {
            case 'speech_output': {
                if (ok) {
                    this.outputAudioNode?.port.postMessage(data.result.audio)
                }

                break
            }

            default:
        }
    },

    /** @param {Float32Array} audio  */
    async transcribe(audio) {
        const { ok, data } = await this.send('transcribe', {
            pcm: audio
        })

        if (ok) {
            const { text = '' } = JSON.parse(data)

            await this.startSpeechStream()
            await this.pushSpeechChunk(text)
            await this.endSpeechStream()
        }
    },

    async startSpeechStream() {
        await this.send('speech_start')
    },

    async endSpeechStream() {
        await this.send('speech_close')
    },

    /** @param {string} text */
    async pushSpeechChunk(text) {
        console.log(await this.send('speech_chunk', { chunk: text }))
    },

    // setup APIs
    /**
     * @see https://huggingface.co/spaces/webml-community/conversational-webgpu/blob/main/src/App.jsx
     */
    async startOutputAudio() {
        this.outputAudioContext = new AudioContext({
            sampleRate: 24000
        })

        this.outputAudioContext.resume()

        const blob = new Blob([`(${speechWorklet.toString()})()`], {
            type: 'application/javascript'
        })

        const url = URL.createObjectURL(blob)
        await this.outputAudioContext.audioWorklet.addModule(url)
        URL.revokeObjectURL(url)

        this.outputAudioNode = new AudioWorkletNode(
            this.outputAudioContext,
            'buffered-audio-worklet-processor'
        )

        this.outputAudioNode.port.onmessage = event => {
            if (event.data.type === 'playback_ended') {
                // setPlaying(false)
                // setIsSpeaking(false)
                // worker.current?.postMessage({ type: 'playback_ended' })
            }
        }

        const outputAnalyser = this.outputAudioContext.createAnalyser()
        outputAnalyser.fftSize = 256

        this.outputAudioNode.connect(outputAnalyser)
        outputAnalyser.connect(this.outputAudioContext.destination)

        // const outputDataArray = new Uint8Array(outputAnalyser.frequencyBinCount)
    },

    async startSpeech() {
        const { ok, data } = await this.send('init')

        if (!ok) {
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
                if (this.state === 'loading') {
                    return
                }

                this.state = 'listening'
            },
            onSpeechEnd: audio => {
                if (this.state === 'loading') {
                    return
                }

                this.transcribe(audio)
                this.state = 'idle'
            }
        })

        this.vad.start()
    },

    // utils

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
    async send(event, payload, waitFor) {
        const worker = this.worker

        if (!worker) {
            throw new Error('init worker first')
        }

        return new Promise(resolve => {
            /**
             * @param {MessageEvent} workerEvent
             */
            const handle = workerEvent => {
                if (workerEvent.data.type === (waitFor ?? event)) {
                    resolve({
                        ok: workerEvent.data.ok,
                        data: workerEvent.data.data
                    })

                    worker.removeEventListener('message', handle)
                }
            }

            worker.addEventListener('message', handle)
            worker.postMessage({ type: event, data: payload })
        })
    }
}))

Alpine.start()
