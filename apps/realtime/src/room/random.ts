function cryptoRandom(): number {
  return (crypto.getRandomValues(new Uint32Array(1))[0] ?? 0) / 2 ** 32;
}

let source = cryptoRandom;

export function roomRandom(): number {
  return source();
}

export function setRoomRandomForTest(random = cryptoRandom): void {
  source = random;
}
