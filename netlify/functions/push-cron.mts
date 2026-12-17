/**
 * Netlify Scheduled Function — Disparador Automático de Alarmes & Lembretes (App 100% Fechado)
 * Executa automaticamente a cada 5 minutos nos servidores do Netlify, mesmo quando nenhum
 * dispositivo está com o navegador ou PWA aberto.
 */
import { runScheduledPushSweep } from "./push-api.mts";

export default async function handler(): Promise<Response> {
  const result = await runScheduledPushSweep();
  return new Response(JSON.stringify(result), {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

export const config = {
  schedule: "*/5 * * * *",
};
