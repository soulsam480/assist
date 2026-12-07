declare global {
    export type CactusArgType = 'number' | 'string' | 'boolean' | 'array'

    export type CactusReturnType = CactusArgType | 'null'

    export interface CactusModule {
        // WASM runtime
        wasmBinary: ArrayBuffer

        HEAPU8: Uint8Array
        HEAPF32: Float32Array

        UTF8ToString(ptr: number): string

        ccall<T = number>(
            ident: string,
            returnType: CactusReturnType,
            argTypes: CactusArgType[],
            args: unknown[]
        ): T

        cwrap(
            ident: string,
            returnType: CactusReturnType,
            argTypes: CactusArgType[]
        ): (...args: any[]) => any

        // Memory management
        _malloc(size: number): number
        _free(ptr: number): void

        // Model management
        _cactus_load(cactPtr: number, size: number): number

        _cactus_models(): number

        _cactus_last_error(): number

        // Initialization
        _cactus_init(
            systemPromptPtr: number,
            toolsJsonPtr: number,
            toolIndexPathPtr: number
        ): number

        // Text + audio completion
        _cactus_complete(
            inputPtr: number,
            pcmPtr: number,
            samples: number,
            maxNewTokens: number,
            outPtr: number,
            outCapacity: number
        ): number

        // Audio configuration
        _cactus_set_audio(
            languagePtr: number,
            keywordsPtr: number,
            wordTimestamps: number
        ): void

        _cactus_reset(): void

        // One-shot transcription
        _cactus_transcribe(
            pcmPtr: number,
            samples: number,
            languagePtr: number,
            keywordsPtr: number,
            wordTimestamps: number,
            outPtr: number,
            outCapacity: number
        ): number

        // Streaming transcription
        _cactus_stream_transcribe_process(
            pcmPtr: number,
            samples: number,
            languagePtr: number,
            keywordsPtr: number,
            outPtr: number,
            outCapacity: number
        ): number

        _cactus_stream_transcribe_stop(
            outPtr: number,
            outCapacity: number
        ): number

        // Image description
        _cactus_describe(
            rgbPtr: number,
            width: number,
            height: number,
            optionsPtr: number,
            languagePtr: number,
            keywordsPtr: number,
            outPtr: number,
            outCapacity: number
        ): number

        // Embeddings
        _cactus_embed(
            inputPtr: number,
            pcmPtr: number,
            samples: number,
            outPtr: number,
            outCapacity: number
        ): number
    }

    export interface CactusOptions {
        wasmBinary?: ArrayBuffer
        locateFile?: (path: string) => string
        [key: string]: unknown
    }

    export type CactusFactory = (
        options?: CactusOptions
    ) => Promise<CactusModule>

    declare const createCactus: CactusFactory
}

export interface TranscribeOptions {
    language?: string
    keywords?: string
    wordTimestamps?: boolean
}

export interface CactusASR {
    transcribe(pcm: Float32Array, options?: TranscribeOptions): string
}

export {}
