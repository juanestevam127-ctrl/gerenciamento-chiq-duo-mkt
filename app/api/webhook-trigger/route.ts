import { NextRequest, NextResponse } from 'next/server';
import { nocodb } from '@/lib/nocodb';
import { getTodayBrazil } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const WEBHOOK_ENVIA_NAO_POSTAGENS_INSTAGRAM = 'https://criadordigital-n8n-webhook.5rqumh.easypanel.host/webhook/envia-nao-postagens';
const WEBHOOK_ENVIA_NAO_POSTAGENS_FACEBOOK = 'https://criadordigital-n8n-webhook.5rqumh.easypanel.host/webhook/envia-nao-postagens-facebook';

function clientHasFacebook(cliente: any): boolean {
    if (!cliente) return false;
    return !!(cliente.token_facebook || (cliente.id_pagina_facebook && cliente.token_facebook));
}

function resolveWebhookUrl(cliente: any, fallbackUrl?: string): string {
    if (clientHasFacebook(cliente)) {
        return WEBHOOK_ENVIA_NAO_POSTAGENS_FACEBOOK;
    }
    return WEBHOOK_ENVIA_NAO_POSTAGENS_INSTAGRAM;
}

// Disparo individual
export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const { clienteId, id_instagram, webhookUrl } = body;

        let cliente = null;
        if (clienteId) {
            cliente = await nocodb.clientes.getById(clienteId);
        } else if (id_instagram) {
            cliente = await nocodb.clientes.getByInstagramId(id_instagram);
        }

        const finalIdInstagram = cliente?.id_instagram || id_instagram;
        const today = getTodayBrazil();

        // Intervalo de segurança: 5 minutos entre disparos manuais por cliente
        const INTERVAL_MS = 5 * 60 * 1000;
        let logs: any[] = [];
        if (finalIdInstagram) {
            logs = await nocodb.webhookRetryLog.list({ date: today, id_instagram: finalIdInstagram });
            if (logs.length > 0) {
                const lastRetry = logs.reduce((latest, current) => {
                    return new Date(current.disparado_em).getTime() > new Date(latest.disparado_em).getTime() ? current : latest;
                }, logs[0]);
                const lastTime = new Date(lastRetry.disparado_em).getTime();
                if (Date.now() - lastTime < INTERVAL_MS) {
                    const remainingSec = Math.ceil((INTERVAL_MS - (Date.now() - lastTime)) / 1000);
                    const remainingMin = Math.ceil(remainingSec / 60);
                    return NextResponse.json(
                        { error: `Aguarde ${remainingMin} min (${remainingSec}s) para disparar novamente para este cliente.` },
                        { status: 429 }
                    );
                }
            }
        }

        const hasFb = clientHasFacebook(cliente);
        const targetUrl = resolveWebhookUrl(cliente, webhookUrl);

        const payload = {
            id_instagram: finalIdInstagram,
            clienteId: cliente?.id || clienteId,
            nome_cliente: cliente?.nome_cliente,
            username_instagram: cliente?.username_instagram,
            id_pagina_facebook: cliente?.id_pagina_facebook || null,
            token_facebook: cliente?.token_facebook || null,
            tem_facebook: hasFb,
            trigger: 'nao_postado',
            timestamp: new Date().toISOString()
        };

        const response = await fetch(targetUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });

        if (!response.ok) {
            console.error(`Webhook error: ${response.status} ${response.statusText}`);
            return NextResponse.json(
                { error: `Webhook retornou status ${response.status}` },
                { status: 502 }
            );
        }

        // Registrar tentativa no log do NocoDB
        if (finalIdInstagram) {
            await nocodb.webhookRetryLog.create({
                id_instagram: finalIdInstagram,
                data_postagem: today,
                tentativa: logs.length + 1,
                disparado_em: new Date().toISOString(),
                status: 'success',
            });
        }

        return NextResponse.json({ success: true, clienteId, targetUrl, tem_facebook: hasFb });
    } catch (error: any) {
        console.error('Error triggering webhook:', error);
        return NextResponse.json(
            { error: 'Erro ao disparar webhook', details: error.message },
            { status: 500 }
        );
    }
}

// Disparo em lote (envia 1 webhook por cliente em lotes controlados de 5 sem sobrecarregar n8n/NocoDB)
export async function PUT(request: NextRequest) {
    try {
        const body = await request.json();
        const { targets } = body as { targets: { clienteId: string; id_instagram?: string; webhookUrl?: string }[] };

        if (!targets || targets.length === 0) {
            return NextResponse.json({ error: 'Nenhum cliente para disparar' }, { status: 400 });
        }

        const today = getTodayBrazil();
        const INTERVAL_MS = 5 * 60 * 1000;
        const now = Date.now();

        // Buscar clientes e todos os logs de hoje em APENAS 2 chamadas paralelas ao NocoDB (evita 90 chamadas simultâneas)
        const [allClients, todayLogs] = await Promise.all([
            nocodb.clientes.list(),
            nocodb.webhookRetryLog.list({ date: today }),
        ]);

        const clientMap = new Map<string, any>();
        for (const c of allClients) {
            clientMap.set(String(c.id), c);
            if (c.id_instagram) clientMap.set(String(c.id_instagram), c);
        }

        const logsByIg = new Map<string, any[]>();
        for (const log of todayLogs) {
            const ig = String(log.id_instagram);
            if (!logsByIg.has(ig)) logsByIg.set(ig, []);
            logsByIg.get(ig)!.push(log);
        }

        const BATCH_SIZE = 5;
        const summary: any[] = [];

        for (let i = 0; i < targets.length; i += BATCH_SIZE) {
            const batch = targets.slice(i, i + BATCH_SIZE);

            const batchResults = await Promise.allSettled(
                batch.map(async (target) => {
                    const cliente =
                        clientMap.get(String(target.clienteId)) ||
                        (target.id_instagram ? clientMap.get(String(target.id_instagram)) : null);
                    const finalIdInstagram = cliente?.id_instagram || target.id_instagram;

                    const clientLogs = finalIdInstagram ? (logsByIg.get(String(finalIdInstagram)) || []) : [];
                    if (clientLogs.length > 0) {
                        const lastRetry = clientLogs.reduce((latest, current) => {
                            return new Date(current.disparado_em).getTime() > new Date(latest.disparado_em).getTime()
                                ? current
                                : latest;
                        }, clientLogs[0]);
                        const lastTime = new Date(lastRetry.disparado_em).getTime();
                        if (now - lastTime < INTERVAL_MS) {
                            const remainingMin = Math.ceil((INTERVAL_MS - (now - lastTime)) / 60000);
                            return {
                                clienteId: target.clienteId,
                                ok: false,
                                skippedInterval: true,
                                status: 429,
                                error: `Aguardando intervalo de 5 min (~${remainingMin}m)`,
                            };
                        }
                    }

                    const hasFb = clientHasFacebook(cliente);
                    const targetUrl = resolveWebhookUrl(cliente, target.webhookUrl);

                    const payload = {
                        id_instagram: finalIdInstagram,
                        clienteId: cliente?.id || target.clienteId,
                        nome_cliente: cliente?.nome_cliente,
                        username_instagram: cliente?.username_instagram,
                        id_pagina_facebook: cliente?.id_pagina_facebook || null,
                        token_facebook: cliente?.token_facebook || null,
                        tem_facebook: hasFb,
                        trigger: 'nao_postado',
                        timestamp: new Date().toISOString(),
                    };

                    const controller = new AbortController();
                    const timeout = setTimeout(() => controller.abort(), 15000);
                    let res: Response;
                    try {
                        res = await fetch(targetUrl, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(payload),
                            signal: controller.signal,
                        });
                    } finally {
                        clearTimeout(timeout);
                    }

                    if (res.ok && finalIdInstagram) {
                        try {
                            await nocodb.webhookRetryLog.create({
                                id_instagram: finalIdInstagram,
                                data_postagem: today,
                                tentativa: clientLogs.length + 1,
                                disparado_em: new Date().toISOString(),
                                status: 'success',
                            });
                        } catch (logErr) {
                            console.error('Erro ao salvar log de webhook:', logErr);
                        }
                    }

                    return {
                        clienteId: target.clienteId,
                        targetUrl,
                        status: res.status,
                        ok: res.ok,
                        tem_facebook: hasFb,
                        error: res.ok ? undefined : `HTTP ${res.status}`,
                    };
                })
            );

            batchResults.forEach((r, idx) => {
                if (r.status === 'fulfilled') {
                    summary.push(r.value);
                } else {
                    summary.push({
                        clienteId: batch[idx].clienteId,
                        ok: false,
                        status: 500,
                        error: r.reason?.message || 'Erro de conexão com webhook',
                    });
                }
            });
        }

        const successCount = summary.filter(s => s.ok).length;
        const skippedCount = summary.filter(s => s.skippedInterval).length;
        const failedCount = summary.length - successCount - skippedCount;

        return NextResponse.json({
            success: true,
            successCount,
            skippedCount,
            failedCount,
            total: targets.length,
            summary,
        });
    } catch (error: any) {
        console.error('Error bulk triggering webhooks:', error);
        return NextResponse.json(
            { error: 'Erro ao disparar webhooks em massa', details: error.message },
            { status: 500 }
        );
    }
}
