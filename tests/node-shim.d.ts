// Declarações mínimas para compilar os testes sem @types/node instalado.
declare module 'node:test' {
  export function test(nome: string, fn: () => void | Promise<void>): void;
}
declare module 'node:assert/strict' {
  const assert: {
    equal(a: unknown, b: unknown, msg?: string): void;
    deepEqual(a: unknown, b: unknown, msg?: string): void;
    ok(v: unknown, msg?: string): void;
    throws(fn: () => unknown, re?: RegExp): void;
  };
  export default assert;
}
