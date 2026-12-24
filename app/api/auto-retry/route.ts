import { NextRequest, NextResponse } from 'next/server';
import { nocodb } from '@/lib/nocodb';
import { Cliente, ControlePostagem, Conteudo, WebhookRetryLog } from '@/types/database';
import { getTodayBrazil } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const WEBHOOK_ENVIA_NAO_POSTAGENS_INSTAGRAM = 'https://criadordigital-n8n-webhook.5rqumh.easypanel.host/webhook/envia-nao-postagens';
const WEBHOOK_ENVIA_NAO_POSTAGENS_FACEBOOK = 'https://criadordigital-n8n-webhook.5rqumh.easypanel.host/webhook/envia-nao-postagens-facebook';

function hasFacebook(cliente: Cliente): boolean {
    return !!(cliente.token_facebook || (cliente.id_pagina_facebook && cliente.token_facebook));
}

function getBrazilMinutesNow(): number {
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'America/Sao_Paulo',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    }).formatToParts(new Date());
    const hh = Number(parts.find(p => p.type === 'hour')?.value || '0');
    const mm = Number(parts.find(p => p.type === 'minute')?.value || '0');
    return hh * 60 + mm;
}

function extractScheduledStories(contents: Conteudo[]): string[] {
    const scheduled: string[] = [];
    contents.forEach(c => {
        if (c.stories) {
            let parsed: any = null;
            try {
                parsed = typeof c.stories === 'string' ? JSON.parse(c.stories) : c.stories;
            } catch {
                parsed = c.stories;
            }
            if (Array.isArray(parsed)) {
                parsed.forEach(url => {
                    if (typeof url === 'string' && url.trim() && !scheduled.includes(url.trim())) {
                        scheduled.push(url.trim());
                    }
                });
            } else if (typeof parsed === 'string' && parsed.trim() && !scheduled.includes(parsed.trim())) {
                scheduled.push(parsed.trim());
            }
        }
    });
    return scheduled;
}

function getMissingTypes(cliente: Cliente, postagens: ControlePostagem[], clientContents: Conteudo[]): string[] {
    const clientHasFb = hasFacebook(cliente);
    const needsFeed = clientContents.some(c => c.imagem_estatica || (c.carrossel && c.carrossel.length > 0) || c.reels);
    const scheduledStories = extractScheduledStories(clientContents);
    const needsStories = scheduledStories.length > 0 || clientContents.some(c => c.stories);
    const storiesTotal = scheduledStories.length;

    const igFeed = postagens.filter(p => p.tipo_postagem === 'FEED');
    const fbFeed = postagens.filter(p => p.tipo_postagem === 'FEED FACEBOOK');
    const igStories = postagens.filter(p => p.tipo_postagem === 'STORIES');
    const fbStories = postagens.filter(p => p.tipo_postagem === 'STORIES FACEBOOK');

    const missing: string[] = [];

    if (needsFeed) {
        if (igFeed.length === 0) missing.push('FEED');
        if (clientHasFb && fbFeed.length === 0) missing.push('FEED FACEBOOK');
    }

    if (needsStories) {
        if (storiesTotal > 0) {
            const postedIgCount = scheduledStories.filter((url, idx) =>
                igStories.some(p => p.conteudo_postado && p.conteudo_postado.trim() === url) ||
                (!igStories.some(p => p.conteudo_postado) && igStories.length > idx)
            ).length;
            if (postedIgCount < storiesTotal) {
                missing.push(postedIgCount > 0 ? `STORIES (${postedIgCount}/${storiesTotal})` : 'STORIES');
            }

            if (clientHasFb) {
                const postedFbCount = scheduledStories.filter((url, idx) =>
                    fbStories.some(p => p.conteudo_postado && p.conteudo_postado.trim() === url) ||
                    (!fbStories.some(p => p.conteudo_postado) && fbStories.length > idx)
                ).length;
                if (postedFbCount < storiesTotal) {
                    missing.push(postedFbCount > 0 ? `STORIES FACEBOOK (${postedFbCount}/${storiesTotal})` : 'STORIES FACEBOOK');
                }
            }
        } else {
            if (igStories.length === 0) missing.push('STORIES');
            if (clientHasFb && fbStories.length === 0) missing.push('STORIES FACEBOOK');
        }
    }

    return missing;
}

/** POST /api/auto-retry
 * Disparo manual para todos os clientes atrasados (incluindo Stories Parciais),
 * processando em lotes controlados de 5 clientes por vez.
 */
export async function POST(request: NextRequest) {
    try {
        const today = getTodayBrazil();
        const nowUtc = new Date();
        const nowMs = nowUtc.getTime();
        const nowBrazilMinutes = getBrazilMinutesNow();

        const [allClients, postagensResult, contentsResult, todayLogs] = await Promise.all([
            nocodb.clientes.list(),
            nocodb.controlePostagens.list({ date: today }),
            nocodb.conteudos.list({ date: today }),
            nocodb.webhookRetryLog.list({ date: today }),
        ]);

        // Filtra apenas clientes com horário programado (exclui perfis de teste sem horário)
        const clientes = allClients.filter(c => c.horario_postagem && c.horario_postagem.trim() !== '');

        if (clientes.length === 0) {
            return NextResponse.json({ message: 'Nenhum cliente configurado', results: [] });
        }

        const allPostagens: ControlePostagem[] = postagensResult || [];
        const logsByIg = new Map<string, WebhookRetryLog[]>();
        for (const log of todayLogs) {
            const ig = String(log.id_instagram);
            if (!logsByIg.has(ig)) logsByIg.set(ig, []);
            logsByIg.get(ig)!.push(log);
        }

        const results: any[] = [];
        const toDispatch: {
            cliente: Cliente;
            missing: string[];
            tentativasCount: number;
        }[] = [];

        const INTERVAL_MS = 5 * 60 * 1000; // 5 minutos

        for (const cliente of clientes) {
            const clientContents = contentsResult.filter(
                c => !c.id_instagram || c.id_instagram === cliente.id_instagram
            );

            if (clientContents.length === 0) {
                results.push({
                    cliente: cliente.nome_cliente,
                    username_instagram: cliente.username_instagram,
                    action: 'pulado',
                    reason: 'Sem conteudo cadastrado para hoje',
                });
                continue;
            }

            const [hh, mm] = (cliente.horario_postagem || '').split(':').map(Number);
            if (isNaN(hh) || isNaN(mm)) continue;

            const scheduledMinutes = hh * 60 + mm;
            if (nowBrazilMinutes < scheduledMinutes) {
                results.push({
                    cliente: cliente.nome_cliente,
                    username_instagram: cliente.username_instagram,
                    action: 'aguardando',
                    reason: 'Horario ainda nao passou',
                });
                continue;
            }

            const clientePostagens = allPostagens.filter(p => p.id_instagram === cliente.id_instagram);
            const missing = getMissingTypes(cliente, clientePostagens, clientContents);

            if (missing.length === 0) {
                results.push({
                    cliente: cliente.nome_cliente,
                    username_instagram: cliente.username_instagram,
                    action: 'completo',
                });
                continue;
            }

            const logs = logsByIg.get(String(cliente.id_instagram)) || [];
            const tentativasCount = logs.length;

            if (tentativasCount > 0) {
                const lastRetry = logs.reduce((latest, current) => {
                    return new Date(current.disparado_em).getTime() > new Date(latest.disparado_em).getTime()
                        ? current
                        : latest;
                }, logs[0]);

                const lastRetryTime = new Date(lastRetry.disparado_em).getTime();
                const nextAllowedTime = new Date(lastRetryTime + INTERVAL_MS);

                if (nowMs < nextAllowedTime.getTime()) {
                    results.push({
                        cliente: cliente.nome_cliente,
                        username_instagram: cliente.username_instagram,
                        action: 'aguardando_intervalo',
                        tentativa_atual: tentativasCount,
                        proximo_disparo: nextAllowedTime.toISOString(),
                    });
                    continue;
                }
            }

            toDispatch.push({ cliente, missing, tentativasCount });
        }

        // Dispara em lotes controlados de 5 clientes por vez
        const BATCH_SIZE = 5;
        for (let i = 0; i < toDispatch.length; i += BATCH_SIZE) {
            const batch = toDispatch.slice(i, i + BATCH_SIZE);

            const batchRes = await Promise.all(
                batch.map(async ({ cliente, missing, tentativasCount }) => {
                    const clientHasFb = hasFacebook(cliente);
                    const targetWebhookUrl = clientHasFb
                        ? WEBHOOK_ENVIA_NAO_POSTAGENS_FACEBOOK
                        : WEBHOOK_ENVIA_NAO_POSTAGENS_INSTAGRAM;

                    const nextTentativa = tentativasCount + 1;
                    let webhookStatus: 'success' | 'failed' = 'failed';

                    const payload = {
                        id_instagram: cliente.id_instagram,
                        clienteId: cliente.id,
                        nome_cliente: cliente.nome_cliente,
                        username_instagram: cliente.username_instagram,
                        id_pagina_facebook: cliente.id_pagina_facebook || null,
                        token_facebook: cliente.token_facebook || null,
                        tem_facebook: clientHasFb,
                        trigger: 'nao_postado',
                        tentativa: nextTentativa,
                        data_postagem: today,
                        timestamp: nowUtc.toISOString(),
                        faltam: missing,
                    };

                    const controller = new AbortController();
                    const timeout = setTimeout(() => controller.abort(), 15000);
                    try {
                        const webhookRes = await fetch(targetWebhookUrl, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(payload),
                            signal: controller.signal,
                        });
                        webhookStatus = webhookRes.ok ? 'success' : 'failed';
                    } catch (err) {
                        console.error(`Webhook fetch failed for ${cliente.nome_cliente}:`, err);
                        webhookStatus = 'failed';
                    } finally {
                        clearTimeout(timeout);
                    }

                    try {
                        await nocodb.webhookRetryLog.create({
                            id_instagram: cliente.id_instagram,
                            data_postagem: today,
                            tentativa: nextTentativa,
                            disparado_em: nowUtc.toISOString(),
                            status: webhookStatus,
                        });
                    } catch (logErr) {
                        console.error('Erro ao gravar log de retry:', logErr);
                    }

                    return {
                        cliente: cliente.nome_cliente,
                        username_instagram: cliente.username_instagram,
                        id_instagram: cliente.id_instagram,
                        webhook_url: targetWebhookUrl,
                        canal: clientHasFb ? 'Facebook + Instagram' : 'Apenas Instagram',
                        action: 'webhook_disparado',
                        tentativa: nextTentativa,
                        status: webhookStatus,
                        faltam: missing,
                    };
                })
            );

            results.push(...batchRes);
        }

        return NextResponse.json({ success: true, date: today, results });
    } catch (error: any) {
        console.error('Error in auto-retry:', error);
        return NextResponse.json(
            { error: 'Erro no disparo manual', details: error.message },
            { status: 500 }
        );
    }
}
