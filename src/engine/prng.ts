const UINT32 = 2 ** 32
const WARMUP_ROUNDS = 16
/** Above this mean, Poisson draws are split so exp(-mean) cannot underflow. */
const POISSON_CHUNK = 30

function hashName(name: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < name.length; i++) {
    hash = Math.imul(hash ^ name.charCodeAt(i), 0x01000193)
  }
  return hash >>> 0
}

/**
 * Seeded sfc32 generator. Each process in the simulation owns a named stream, so
 * extra draws in one (say, noise flow) never shift the numbers another one sees.
 */
export class RandomStream {
  private a: number
  private b: number
  private c: number
  private counter = 1

  constructor(seed: number, name: string) {
    this.a = seed >>> 0
    this.b = hashName(name)
    this.c = 0x9e3779b9
    for (let i = 0; i < WARMUP_ROUNDS; i++) this.next()
  }

  /** Uniform on [0, 1). */
  next(): number {
    const sum = (this.a + this.b + this.counter) | 0
    this.counter = (this.counter + 1) | 0
    this.a = this.b ^ (this.b >>> 9)
    this.b = (this.c + (this.c << 3)) | 0
    this.c = (((this.c << 21) | (this.c >>> 11)) + sum) | 0
    return (sum >>> 0) / UINT32
  }

  /** Integer on [low, high], both ends included. */
  integer(low: number, high: number): number {
    return low + Math.floor(this.next() * (high - low + 1))
  }

  normal(): number {
    const radius = Math.sqrt(-2 * Math.log(1 - this.next()))
    return radius * Math.cos(2 * Math.PI * this.next())
  }

  exponential(mean: number): number {
    return -mean * Math.log(1 - this.next())
  }

  poisson(mean: number): number {
    let count = 0
    let left = mean
    while (left > POISSON_CHUNK) {
      count += this.poissonByProduct(POISSON_CHUNK)
      left -= POISSON_CHUNK
    }
    return count + (left > 0 ? this.poissonByProduct(left) : 0)
  }

  private poissonByProduct(mean: number): number {
    const limit = Math.exp(-mean)
    let product = this.next()
    let count = 0
    while (product > limit) {
      product *= this.next()
      count++
    }
    return count
  }
}
