import type { Response } from "express";

type Registro = { erros: number; liberaEm: number };

const registros = new Map<string, Registro>();
const filas = new Map<string, Promise<unknown>>();

export type Conferencia = { ok: boolean; esperarSegundos: number };

function lerRegistro(chave: string) {
  const registro = registros.get(chave);
  if (registro && registro.liberaEm <= Date.now()) {
    registros.delete(chave);
    return undefined;
  }
  return registro;
}

function contarErro(chave: string, janelaSegundos: number) {
  const registro = lerRegistro(chave);
  if (registro) {
    registro.erros += 1;
    return;
  }
  for (const outra of registros.keys()) lerRegistro(outra);
  registros.set(chave, { erros: 1, liberaEm: Date.now() + janelaSegundos * 1000 });
}

/**
 * Confere uma senha ou PIN e conta só os erros: a turma inteira pode entrar no mesmo minuto.
 * As conferências da mesma chave acontecem uma por vez. Em paralelo, uma rajada de palpites
 * passaria antes de o primeiro erro ser contado.
 */
export async function conferirComLimite(
  chave: string,
  maximo: number,
  janelaSegundos: number,
  conferir: () => Promise<boolean>
): Promise<Conferencia> {
  const anterior = filas.get(chave) ?? Promise.resolve();
  const vez = anterior.then(async () => {
    const registro = lerRegistro(chave);
    if (registro && registro.erros >= maximo) {
      return { ok: false, esperarSegundos: Math.ceil((registro.liberaEm - Date.now()) / 1000) };
    }
    const ok = await conferir();
    if (!ok) contarErro(chave, janelaSegundos);
    return { ok, esperarSegundos: 0 };
  });

  const fim = vez.then(() => {}, () => {});
  filas.set(chave, fim);
  try {
    return await vez;
  } finally {
    if (filas.get(chave) === fim) filas.delete(chave);
  }
}

export function responderEspera(res: Response, segundos: number) {
  res.set("Retry-After", String(segundos));
  return res.status(429).json({ error: "TOO_MANY_ATTEMPTS", retryAfterSeconds: segundos });
}
