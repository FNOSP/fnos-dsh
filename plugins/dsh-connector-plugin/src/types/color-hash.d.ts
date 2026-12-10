/**
 * `color-hash` 未自带类型声明。
 *
 * 只声明本项目用到的部分：构造函数选项与 hsl()。
 * 上架版本 2.0.2 的 `main` 是 CJS、`module` 是 ESM，由 tsdown 打包时统一处理。
 */
declare module 'color-hash' {
  export interface ColorHashOptions {
    lightness?: number[]
    saturation?: number[]
    hue?: { min?: number; max?: number } | number[]
    hash?: (input: string) => number
  }

  export default class ColorHash {
    constructor(options?: ColorHashOptions)
    /** 返回 [h, s, l]，其中 s / l 为 0..1。 */
    hsl(input: string): [number, number, number]
    rgb(input: string): [number, number, number]
    hex(input: string): string
  }
}

/** color-hash 的 ESM 构建（默认导出类），避开 CJS 默认导出互操作问题。 */
declare module 'color-hash/dist/esm.js' {
  import ColorHash from 'color-hash'
  export default ColorHash
}
