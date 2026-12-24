'use client';

import { useState } from 'react';
import { AlertTriangle, Clock, Send, Loader2, RefreshCw } from 'lucide-react';
import { Cliente } from '@/types/database';

interface AlertItemProps {
    cliente: Cliente;
    status: 'late' | 'pending' | 'partial';
    horaProgramada: string | null;
    conteudos: string[];
    isPartialStories?: boolean;
    storiesPostedIgCount?: number;
    storiesPostedFbCount?: number;
    storiesTotal?: number;
    hasFacebook?: boolean;
}

function AlertItem({
    cliente,
    status,
    horaProgramada,
    conteudos,
    isPartialStories,
    storiesPostedIgCount,
    storiesPostedFbCount,
    storiesTotal,
    hasFacebook,
    isBulkSent,
    bulkError,
    onWebhookSent,
}: AlertItemProps & {
    isBulkSent?: boolean;
    bulkError?: string;
    onWebhookSent: (id: string) => void;
}) {
    const [firing, setFiring] = useState(false);
    const [firedLocal, setFiredLocal] = useState(false);
    const [errorLocal, setErrorLocal] = useState('');

    const fired = firedLocal || Boolean(isBulkSent);
    const error = errorLocal || bulkError || '';
    const isActionable = status === 'late';

    const fireWebhook = async () => {
        setFiring(true);
        setErrorLocal('');
        try {
            const res = await fetch('/api/webhook-trigger', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    clienteId: cliente.id,
                    id_instagram: cliente.id_instagram,
                    webhookUrl: cliente.webhook,
                    trigger: 'manual_start',
                    timestamp: new Date().toISOString(),
                }),
            });
            if (res.ok) {
                setFiredLocal(true);
                onWebhookSent(cliente.id);
            } else {
                const data = await res.json();
                setErrorLocal(data.error || 'Erro ao disparar');
            }
        } catch {
            setErrorLocal('Erro de conexão');
        } finally {
            setFiring(false);
        }
    };

    return (
        <div
            className={`flex items-center justify-between p-3 rounded-lg border mb-2 ${
                isActionable && isPartialStories
                    ? 'bg-amber-500/10 border-amber-500/25 hover:bg-amber-500/15'
                    : isActionable
                    ? 'bg-red-500/10 border-red-500/20 hover:bg-red-500/15'
                    : 'bg-blue-500/10 border-blue-500/20 hover:bg-blue-500/15'
            } transition-colors`}
        >
            <div className="flex items-center gap-3 flex-1 min-w-0">
                <div
                    className={`p-2 rounded-full shrink-0 ${
                        isActionable && isPartialStories
                            ? 'bg-amber-500/20 text-amber-400'
                            : isActionable
                            ? 'bg-red-500/20 text-red-400'
                            : 'bg-blue-500/20 text-blue-400'
                    }`}
                >
                    {isActionable ? <AlertTriangle className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
                </div>
                <div className="min-w-0 flex-1">
                    <div className="flex flex-col">
                        <div className="flex items-center gap-1.5 flex-wrap">
                            <h4 className="text-white font-medium text-sm truncate leading-tight">
                                {cliente.nome_cliente}
                            </h4>
                            {isPartialStories && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                                    Stories Parcial ({storiesPostedIgCount ?? 0}/{storiesTotal ?? 0} IG
                                    {hasFacebook ? ` • ${storiesPostedFbCount ?? 0}/${storiesTotal ?? 0} FB` : ''})
                                </span>
                            )}
                        </div>
                        <span className="text-[11px] text-purple-400 font-medium leading-tight">
                            @{cliente.username_instagram}
                        </span>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-400 flex-wrap mt-0.5">
                        {isActionable ? (
                            <span className={isPartialStories ? 'text-amber-300' : 'text-red-300'}>
                                {isPartialStories
                                    ? `Parcial / Atrasado (Era às ${horaProgramada})`
                                    : `Atrasado (Era às ${horaProgramada})`}
                            </span>
                        ) : (
                            <span className="text-blue-300">Aguardando {horaProgramada}</span>
                        )}
                        {conteudos.length > 0 && (
                            <>
                                <span>•</span>
                                <span>{conteudos.join(', ')}</span>
                            </>
                        )}
                    </div>
                    {error && <p className="text-xs text-red-400 mt-0.5">{error}</p>}
                </div>
            </div>

            {isActionable && (
                <button
                    onClick={fireWebhook}
                    disabled={firing || fired}
                    title={
                        fired
                            ? 'Webhook disparado!'
                            : isPartialStories
                            ? 'Disparar novamente para completar stories faltantes'
                            : 'Disparar webhook'
                    }
                    className={`ml-2 shrink-0 flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg font-medium transition-all ${
                        fired
                            ? 'bg-green-600/30 text-green-300 border border-green-500/30 cursor-default'
                            : isPartialStories
                            ? 'bg-amber-600/80 text-white hover:bg-amber-600 border border-amber-500/50 disabled:opacity-60'
                            : 'bg-red-600/80 text-white hover:bg-red-600 border border-red-500/50 disabled:opacity-60'
                    }`}
                >
                    {firing ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : fired ? (
                        <>✓ Enviado</>
                    ) : isPartialStories ? (
                        <>
                            <RefreshCw className="w-3.5 h-3.5" />
                            Completar
                        </>
                    ) : (
                        <>
                            <Send className="w-3.5 h-3.5" />
                            Start
                        </>
                    )}
                </button>
            )}
        </div>
    );
}

export function AlertsList({ alerts }: { alerts: AlertItemProps[] }) {
    const [sentIds, setSentIds] = useState<Set<string>>(new Set());
    const [bulkErrors, setBulkErrors] = useState<Record<string, string>>({});
    const [bulkFiring, setBulkFiring] = useState(false);
    const [bulkResult, setBulkResult] = useState('');

    // Todos os clientes atrasados (incluindo Stories Parciais atrasados) entram no disparo em massa, independente da coluna webhook estar preenchida
    const late = alerts.filter(a => a.status === 'late');
    const pending = alerts.filter(a => a.status !== 'late');

    const remainingTargets = late.filter(a => !sentIds.has(a.cliente.id));

    const markSent = (id: string) => {
        setSentIds(prev => new Set([...prev, id]));
        setBulkErrors(prev => {
            if (!prev[id]) return prev;
            const next = { ...prev };
            delete next[id];
            return next;
        });
    };

    const fireAllWebhooks = async () => {
        const targets = remainingTargets.map(a => ({
            clienteId: a.cliente.id,
            id_instagram: a.cliente.id_instagram,
            webhookUrl: a.cliente.webhook || undefined,
        }));

        if (targets.length === 0) return;

        setBulkFiring(true);
        setBulkResult('');
        setBulkErrors({});
        try {
            const res = await fetch('/api/webhook-trigger', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ targets }),
            });
            const data = await res.json();
            if (res.ok) {
                const newSent = new Set(sentIds);
                const newErrors: Record<string, string> = {};

                for (const item of data.summary || []) {
                    if (item.ok) {
                        newSent.add(String(item.clienteId));
                    } else if (item.error) {
                        newErrors[String(item.clienteId)] = item.error;
                    }
                }

                setSentIds(newSent);
                setBulkErrors(newErrors);

                const parts = [`✓ ${data.successCount}/${data.total} webhooks disparados`];
                if (data.skippedCount > 0) parts.push(`${data.skippedCount} aguardando 5 min`);
                if (data.failedCount > 0) parts.push(`${data.failedCount} com falha (clique para reenviar)`);
                setBulkResult(parts.join(' • '));
            } else {
                setBulkResult(`Erro: ${data.error}`);
            }
        } catch {
            setBulkResult('Erro de conexão ao disparar em lote');
        } finally {
            setBulkFiring(false);
        }
    };

    return (
        <div className="glass-card rounded-xl overflow-hidden flex flex-col h-[500px]">
            <div className="p-4 border-b border-white/10 bg-slate-900/30">
                <div className="flex items-center justify-between gap-2">
                    <h3 className="font-semibold text-white">Alertas e Pendências</h3>
                    {late.length > 1 && (
                        <button
                            onClick={fireAllWebhooks}
                            disabled={bulkFiring || remainingTargets.length === 0}
                            className="flex items-center gap-1.5 text-xs px-3 py-1.5 bg-red-600/80 hover:bg-red-600 text-white border border-red-500/50 rounded-lg font-medium transition-all disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                        >
                            {bulkFiring ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                                <Send className="w-3.5 h-3.5" />
                            )}
                            {remainingTargets.length === late.length
                                ? `Disparar todos (${late.length})`
                                : remainingTargets.length > 0
                                ? `Disparar restantes (${remainingTargets.length})`
                                : `Todos enviados (${late.length})`}
                        </button>
                    )}
                </div>
                {bulkResult && (
                    <p
                        className={`text-xs mt-1.5 ${
                            bulkResult.includes('falha') || bulkResult.startsWith('Erro')
                                ? 'text-amber-300'
                                : 'text-green-400'
                        }`}
                    >
                        {bulkResult}
                    </p>
                )}
            </div>

            <div className="overflow-y-auto p-4 flex-1 scrollbar-thin scrollbar-thumb-slate-700 scrollbar-track-transparent">
                {late.length > 0 && (
                    <div className="mb-6">
                        <h4 className="text-xs font-semibold text-red-400 uppercase tracking-wider mb-2 flex items-center gap-2">
                            🔴 Ação Necessária ({late.length})
                        </h4>
                        {late.map((alert) => (
                            <AlertItem
                                key={alert.cliente.id}
                                {...alert}
                                isBulkSent={sentIds.has(alert.cliente.id)}
                                bulkError={bulkErrors[alert.cliente.id]}
                                onWebhookSent={markSent}
                            />
                        ))}
                    </div>
                )}

                {pending.length > 0 && (
                    <div>
                        <h4 className="text-xs font-semibold text-blue-400 uppercase tracking-wider mb-2 flex items-center gap-2">
                            🟡 Próximos Horários ({pending.length})
                        </h4>
                        {pending.map((alert) => (
                            <AlertItem
                                key={alert.cliente.id}
                                {...alert}
                                onWebhookSent={markSent}
                            />
                        ))}
                    </div>
                )}

                {late.length === 0 && pending.length === 0 && (
                    <div className="text-center py-10 text-slate-500">
                        <p>Nenhum alerta no momento.</p>
                    </div>
                )}
            </div>
        </div>
    );
}
