/// <reference types="kokoro-js" />

declare module 'https://esm.sh/kokoro-js?bundle=false' {
    export * from 'kokoro-js'
}

declare module '/vendor/cactus/cactus.mjs' {
    export default createCactus
}
