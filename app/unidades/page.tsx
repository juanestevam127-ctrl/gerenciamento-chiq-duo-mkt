'use client';

import { useState, useEffect, useMemo } from 'react';
import {
    Store,
    RefreshCw,
    Search,
    Phone,
    MapPin,
    Clock,
    AlertTriangle,
    CheckCircle2,
    Loader2,
    MessageSquare,
    X,
} from 'lucide-react';
import { UnidadeProspeccao, StatusProspeccao } from '@/types/database';
import { getTodayBrazil } from '@/lib/utils';

const STATUS_CONFIG: Record<StatusProspeccao, { label: string; badgeClass: string }> = {
    nao_contatado: {
        label: 'Não Contatado',
        badgeClass: 'bg-slate-700/60 text-slate-300 border-slate-600',
    },
    em_contato: {
        label: 'Em Contato',
        badgeClass: 'bg-blue-500/20 text-blue-300 border-blue-500/40',
    },
    interessado: {
        label: 'Interessado',
        badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    },
    proposta_enviada: {
        label: 'Proposta Enviada',
        badgeClass: 'bg-purple-500/20 text-purple-300 border-purple-500/40',
    },
    ja_e_cliente: {
        label: 'Já é Cliente',
        badgeClass: 'bg-green-500/20 text-green-300 border-green-500/40',
    },
    sem_interesse: {
        label: 'Sem Interesse',
        badgeClass: 'bg-red-500/20 text-red-300 border-red-500/40',
    },
};

function formatWhatsAppLink(phone?: string): string | null {
    if (!phone) return null;
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 10) return null;
    const withCountry = digits.startsWith('55') ? digits : `55${digits}`;
    return `https://wa.me/${withCountry}`;
}

export default function UnidadesPage() {
    const [unidades, setUnidades] = useState<UnidadeProspeccao[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isSyncing, setIsSyncing] = useState(false);
    const [savingId, setSavingId] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    // Filters
    const [search, setSearch] = useState('');
    const [estadoFilter, setEstadoFilter] = useState('');
    const [statusFilter, setStatusFilter] = useState<string>('all');
    const [slaFilter, setSlaFilter] = useState(false);

    // Edit Modal / Drawer for notes & SLA
    const [editingUnit, setEditingUnit] = useState<UnidadeProspeccao | null>(null);
    const [editStatus, setEditStatus] = useState<StatusProspeccao>('nao_contatado');
    const [editUltimoContato, setEditUltimoContato] = useState('');
    const [editProximoFollowup, setEditProximoFollowup] = useState('');
    const [editObservacoes, setEditObservacoes] = useState('');

    const todayStr = getTodayBrazil();

    useEffect(() => {
        fetchUnidades();
    }, []);

    const fetchUnidades = async () => {
        setIsLoading(true);
        try {
            const res = await fetch('/api/unidades');
            const data = await res.json();
            if (Array.isArray(data)) setUnidades(data);
        } catch (err) {
            console.error('Erro ao carregar unidades:', err);
        } finally {
            setIsLoading(false);
        }
    };

    const handleSync = async () => {
        setIsSyncing(true);
        setFeedback(null);
        try {
            const res = await fetch('/api/unidades/sync', { method: 'POST' });
            const data = await res.json();
            if (res.ok) {
                setFeedback({
                    type: 'success',
                    text: `Sincronização concluída! ${data.totalFound} unidades encontradas no site da Chiquinho (${data.insertedCount} novas adicionadas).`,
                });
                await fetchUnidades();
            } else {
                setFeedback({ type: 'error', text: data.error || 'Erro ao sincronizar unidades' });
            }
        } catch {
            setFeedback({ type: 'error', text: 'Erro de conexão ao sincronizar unidades' });
        } finally {
            setIsSyncing(false);
        }
    };

    const handleQuickStatusChange = async (unit: UnidadeProspeccao, newStatus: StatusProspeccao) => {
        setSavingId(unit.id);
        const ultimoContato =
            newStatus !== 'nao_contatado' && !unit.ultimo_contato ? todayStr : unit.ultimo_contato;

        try {
            const res = await fetch('/api/unidades', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: unit.id,
                    status: newStatus,
                    ultimo_contato: ultimoContato,
                }),
            });
            if (res.ok) {
                setUnidades(prev =>
                    prev.map(u =>
                        u.id === unit.id
                            ? { ...u, status: newStatus, ultimo_contato: ultimoContato }
                            : u
                    )
                );
            }
        } catch (err) {
            console.error('Erro ao atualizar status:', err);
        } finally {
            setSavingId(null);
        }
    };

    const openEditModal = (unit: UnidadeProspeccao) => {
        setEditingUnit(unit);
        setEditStatus(unit.status);
        setEditUltimoContato(unit.ultimo_contato || todayStr);
        setEditProximoFollowup(unit.proximo_followup || '');
        setEditObservacoes(unit.observacoes || '');
    };

    const handleSaveModal = async () => {
        if (!editingUnit) return;
        setSavingId(editingUnit.id);
        try {
            const res = await fetch('/api/unidades', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: editingUnit.id,
                    status: editStatus,
                    ultimo_contato: editUltimoContato || null,
                    proximo_followup: editProximoFollowup || null,
                    observacoes: editObservacoes || null,
                }),
            });
            if (res.ok) {
                setUnidades(prev =>
                    prev.map(u =>
                        u.id === editingUnit.id
                            ? {
                                  ...u,
                                  status: editStatus,
                                  ultimo_contato: editUltimoContato || undefined,
                                  proximo_followup: editProximoFollowup || undefined,
                                  observacoes: editObservacoes || undefined,
                              }
                            : u
                    )
                );
                setEditingUnit(null);
            }
        } catch (err) {
            console.error('Erro ao salvar unidade:', err);
        } finally {
            setSavingId(null);
        }
    };

    const estadosDisponiveis = useMemo(() => {
        const set = new Set(unidades.map(u => u.estado).filter(Boolean));
        return Array.from(set).sort();
    }, [unidades]);

    const isSlaOverdue = (u: UnidadeProspeccao) => {
        if (!u.proximo_followup) return false;
        if (u.status === 'ja_e_cliente' || u.status === 'sem_interesse') return false;
        return u.proximo_followup <= todayStr;
    };

    const counts = useMemo(() => {
        return {
            total: unidades.length,
            nao_contatado: unidades.filter(u => u.status === 'nao_contatado').length,
            em_contato: unidades.filter(u => u.status === 'em_contato').length,
            interessado: unidades.filter(u => u.status === 'interessado').length,
            proposta_enviada: unidades.filter(u => u.status === 'proposta_enviada').length,
            ja_e_cliente: unidades.filter(u => u.status === 'ja_e_cliente').length,
            slaVencido: unidades.filter(isSlaOverdue).length,
        };
    }, [unidades, todayStr]);

    const filtered = useMemo(() => {
        const q = search.toLowerCase().trim();
        return unidades.filter(u => {
            if (q) {
                const match =
                    u.nome.toLowerCase().includes(q) ||
                    u.cidade.toLowerCase().includes(q) ||
                    u.estado.toLowerCase().includes(q) ||
                    (u.telefone || '').toLowerCase().includes(q) ||
                    (u.observacoes || '').toLowerCase().includes(q);
                if (!match) return false;
            }
            if (estadoFilter && u.estado !== estadoFilter) return false;
            if (statusFilter !== 'all' && u.status !== statusFilter) return false;
            if (slaFilter && !isSlaOverdue(u)) return false;
            return true;
        });
    }, [unidades, search, estadoFilter, statusFilter, slaFilter, todayStr]);

    return (
        <div className="min-h-screen text-slate-200 bg-transparent pb-16">
            {/* Header */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between mb-6 gap-4">
                <div>
                    <h1 className="text-2xl md:text-3xl font-bold text-white bg-gradient-to-r from-purple-400 to-pink-400 bg-clip-text text-transparent flex items-center gap-2">
                        <Store className="w-7 h-7 text-purple-400" />
                        Unidades Chiquinho (Prospecção)
                    </h1>
                    <p className="text-xs md:text-sm text-slate-400 mt-1">
                        Acompanhe todas as franquias, marque interessados, clientes fechados e controle seu SLA de follow-up.
                    </p>
                </div>

                <button
                    onClick={handleSync}
                    disabled={isSyncing}
                    className="inline-flex items-center gap-2 px-4 py-2.5 bg-purple-600 hover:bg-purple-500 text-white text-sm font-semibold rounded-xl shadow-lg shadow-purple-900/30 transition-all disabled:opacity-50"
                >
                    {isSyncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                    {isSyncing ? 'Buscando unidades (aguarde)...' : 'Sincronizar Unidades'}
                </button>
            </div>

            {feedback && (
                <div
                    className={`p-4 rounded-xl mb-6 flex items-center justify-between gap-3 border ${
                        feedback.type === 'success'
                            ? 'bg-green-500/15 border-green-500/30 text-green-300'
                            : 'bg-red-500/15 border-red-500/30 text-red-300'
                    }`}
                >
                    <div className="flex items-center gap-2 text-sm font-medium">
                        <CheckCircle2 className="w-5 h-5 shrink-0" />
                        <span>{feedback.text}</span>
                    </div>
                    <button onClick={() => setFeedback(null)} className="p-1 hover:bg-white/10 rounded">
                        <X className="w-4 h-4" />
                    </button>
                </div>
            )}

            {/* KPIs / Funil */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-6">
                <button
                    onClick={() => { setStatusFilter('all'); setSlaFilter(false); }}
                    className={`glass-card p-3.5 rounded-xl text-left border transition-all ${
                        statusFilter === 'all' && !slaFilter ? 'border-purple-500/60 bg-purple-500/10' : 'border-white/5 hover:border-white/15'
                    }`}
                >
                    <div className="text-[11px] text-slate-400 uppercase font-semibold">Total</div>
                    <div className="text-2xl font-bold text-white mt-0.5">{counts.total}</div>
                </button>

                <button
                    onClick={() => { setStatusFilter('nao_contatado'); setSlaFilter(false); }}
                    className={`glass-card p-3.5 rounded-xl text-left border transition-all ${
                        statusFilter === 'nao_contatado' ? 'border-slate-400 bg-slate-700/30' : 'border-white/5 hover:border-white/15'
                    }`}
                >
                    <div className="text-[11px] text-slate-400 uppercase font-semibold">Não Contatado</div>
                    <div className="text-2xl font-bold text-slate-200 mt-0.5">{counts.nao_contatado}</div>
                </button>

                <button
                    onClick={() => { setStatusFilter('interessado'); setSlaFilter(false); }}
                    className={`glass-card p-3.5 rounded-xl text-left border transition-all ${
                        statusFilter === 'interessado' ? 'border-amber-500 bg-amber-500/10' : 'border-white/5 hover:border-white/15'
                    }`}
                >
                    <div className="text-[11px] text-amber-300 uppercase font-semibold">Interessados</div>
                    <div className="text-2xl font-bold text-amber-400 mt-0.5">{counts.interessado}</div>
                </button>

                <button
                    onClick={() => { setStatusFilter('proposta_enviada'); setSlaFilter(false); }}
                    className={`glass-card p-3.5 rounded-xl text-left border transition-all ${
                        statusFilter === 'proposta_enviada' ? 'border-purple-500 bg-purple-500/10' : 'border-white/5 hover:border-white/15'
                    }`}
                >
                    <div className="text-[11px] text-purple-300 uppercase font-semibold">Proposta</div>
                    <div className="text-2xl font-bold text-purple-400 mt-0.5">{counts.proposta_enviada}</div>
                </button>

                <button
                    onClick={() => { setStatusFilter('ja_e_cliente'); setSlaFilter(false); }}
                    className={`glass-card p-3.5 rounded-xl text-left border transition-all ${
                        statusFilter === 'ja_e_cliente' ? 'border-green-500 bg-green-500/10' : 'border-white/5 hover:border-white/15'
                    }`}
                >
                    <div className="text-[11px] text-green-300 uppercase font-semibold">Já é Cliente</div>
                    <div className="text-2xl font-bold text-green-400 mt-0.5">{counts.ja_e_cliente}</div>
                </button>

                <button
                    onClick={() => { setSlaFilter(v => !v); setStatusFilter('all'); }}
                    className={`glass-card p-3.5 rounded-xl text-left border transition-all ${
                        slaFilter ? 'border-red-500 bg-red-500/15' : 'border-white/5 hover:border-white/15'
                    }`}
                >
                    <div className="text-[11px] text-red-300 uppercase font-semibold flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3" /> SLA Vencido
                    </div>
                    <div className="text-2xl font-bold text-red-400 mt-0.5">{counts.slaVencido}</div>
                </button>
            </div>

            {/* Filters Bar */}
            <div className="glass-card p-4 rounded-xl mb-6 flex flex-col md:flex-row gap-3">
                <div className="relative flex-1">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                        type="text"
                        placeholder="Buscar por nome, cidade, telefone ou anotação..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="w-full bg-slate-900/60 border border-slate-700 rounded-lg pl-9 pr-4 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-purple-500"
                    />
                </div>

                <select
                    value={estadoFilter}
                    onChange={(e) => setEstadoFilter(e.target.value)}
                    className="bg-slate-900/60 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                >
                    <option value="">Todos os Estados ({estadosDisponiveis.length})</option>
                    {estadosDisponiveis.map(uf => (
                        <option key={uf} value={uf}>{uf}</option>
                    ))}
                </select>

                <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="bg-slate-900/60 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                >
                    <option value="all">Todos os Status</option>
                    {Object.entries(STATUS_CONFIG).map(([key, cfg]) => (
                        <option key={key} value={key}>{cfg.label}</option>
                    ))}
                </select>
            </div>

            {/* Table */}
            <div className="glass-card rounded-xl overflow-x-auto border border-white/5">
                {isLoading ? (
                    <div className="p-12 text-center text-slate-400">
                        <Loader2 className="w-8 h-8 animate-spin mx-auto mb-2 text-purple-400" />
                        Carregando unidades...
                    </div>
                ) : unidades.length === 0 ? (
                    <div className="p-14 text-center">
                        <Store className="w-12 h-12 text-slate-600 mx-auto mb-3" />
                        <p className="text-slate-300 font-medium">Nenhuma unidade sincronizada ainda.</p>
                        <p className="text-slate-500 text-xs mt-1 mb-4">
                            Clique em &quot;Sincronizar Unidades&quot; acima para buscar todas as lojas da Chiquinho no Brasil.
                        </p>
                    </div>
                ) : (
                    <>
                        <div className="px-5 py-3 bg-slate-900/30 border-b border-white/5 text-xs text-slate-400">
                            Exibindo <strong className="text-white">{filtered.length}</strong> de {unidades.length} unidades
                        </div>
                        <table className="w-full text-left text-sm">
                            <thead className="bg-slate-900/50 text-slate-300 uppercase text-xs font-semibold border-b border-white/5">
                                <tr>
                                    <th className="px-4 py-3.5">Unidade</th>
                                    <th className="px-4 py-3.5">Cidade / UF</th>
                                    <th className="px-4 py-3.5">Contato</th>
                                    <th className="px-4 py-3.5">Status</th>
                                    <th className="px-4 py-3.5">SLA / Follow-up</th>
                                    <th className="px-4 py-3.5 text-right">Anotações</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-white/5">
                                {filtered.map(unit => {
                                    const waLink = formatWhatsAppLink(unit.telefone);
                                    const overdue = isSlaOverdue(unit);
                                    const cfg = STATUS_CONFIG[unit.status] || STATUS_CONFIG.nao_contatado;

                                    return (
                                        <tr
                                            key={unit.id}
                                            className={`hover:bg-white/[0.03] transition-colors ${
                                                overdue ? 'bg-red-500/[0.04]' : ''
                                            }`}
                                        >
                                            <td className="px-4 py-3.5">
                                                <div className="font-semibold text-white">{unit.nome}</div>
                                                {unit.endereco && (
                                                    <div className="text-[11px] text-slate-400 flex items-center gap-1 mt-0.5 max-w-xs truncate" title={unit.endereco}>
                                                        <MapPin className="w-3 h-3 shrink-0 text-slate-500" />
                                                        {unit.endereco}
                                                    </div>
                                                )}
                                            </td>

                                            <td className="px-4 py-3.5 whitespace-nowrap">
                                                <span className="text-slate-200 font-medium">{unit.cidade}</span>
                                                <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 font-mono">
                                                    {unit.estado}
                                                </span>
                                            </td>

                                            <td className="px-4 py-3.5 whitespace-nowrap">
                                                {unit.telefone ? (
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-xs text-slate-300 font-mono">{unit.telefone}</span>
                                                        {waLink && (
                                                            <a
                                                                href={waLink}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                title="Abrir WhatsApp"
                                                                className="p-1.5 rounded-lg bg-green-600/20 text-green-400 hover:bg-green-600/30 border border-green-500/30 transition-colors"
                                                            >
                                                                <Phone className="w-3.5 h-3.5" />
                                                            </a>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <span className="text-xs text-slate-600">-</span>
                                                )}
                                            </td>

                                            <td className="px-4 py-3.5 whitespace-nowrap">
                                                <select
                                                    value={unit.status}
                                                    disabled={savingId === unit.id}
                                                    onChange={(e) => handleQuickStatusChange(unit, e.target.value as StatusProspeccao)}
                                                    className={`text-xs font-semibold px-2.5 py-1.5 rounded-lg border cursor-pointer focus:outline-none ${cfg.badgeClass} bg-slate-900`}
                                                >
                                                    {Object.entries(STATUS_CONFIG).map(([key, item]) => (
                                                        <option key={key} value={key} className="bg-slate-900 text-white">
                                                            {item.label}
                                                        </option>
                                                    ))}
                                                </select>
                                            </td>

                                            <td className="px-4 py-3.5 whitespace-nowrap">
                                                {unit.proximo_followup ? (
                                                    <div className={`text-xs flex items-center gap-1 font-medium ${overdue ? 'text-red-400 font-bold' : 'text-slate-300'}`}>
                                                        {overdue ? <AlertTriangle className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5 text-slate-400" />}
                                                        {unit.proximo_followup.split('-').reverse().join('/')}
                                                        {overdue && <span className="text-[10px] bg-red-500/20 px-1.5 py-0.5 rounded">Cobrar</span>}
                                                    </div>
                                                ) : (
                                                    <span className="text-xs text-slate-600">Sem SLA</span>
                                                )}
                                            </td>

                                            <td className="px-4 py-3.5 text-right">
                                                <button
                                                    onClick={() => openEditModal(unit)}
                                                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
                                                >
                                                    <MessageSquare className="w-3.5 h-3.5 text-purple-400" />
                                                    {unit.observacoes ? 'Ver / Editar' : 'Anotar / SLA'}
                                                </button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </>
                )}
            </div>

            {/* Modal de SLA e Observações */}
            {editingUnit && (
                <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
                        <div className="flex items-start justify-between">
                            <div>
                                <h3 className="text-lg font-bold text-white">{editingUnit.nome}</h3>
                                <p className="text-xs text-slate-400">{editingUnit.cidade} - {editingUnit.estado}</p>
                            </div>
                            <button onClick={() => setEditingUnit(null)} className="p-1 text-slate-400 hover:text-white">
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-slate-300 mb-1">Status no Funil</label>
                            <select
                                value={editStatus}
                                onChange={(e) => setEditStatus(e.target.value as StatusProspeccao)}
                                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                            >
                                {Object.entries(STATUS_CONFIG).map(([key, cfg]) => (
                                    <option key={key} value={key}>{cfg.label}</option>
                                ))}
                            </select>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-medium text-slate-300 mb-1">Último Contato</label>
                                <input
                                    type="date"
                                    value={editUltimoContato}
                                    onChange={(e) => setEditUltimoContato(e.target.value)}
                                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white [color-scheme:dark]"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-medium text-slate-300 mb-1">Próximo Follow-up (SLA)</label>
                                <input
                                    type="date"
                                    value={editProximoFollowup}
                                    onChange={(e) => setEditProximoFollowup(e.target.value)}
                                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white [color-scheme:dark]"
                                />
                            </div>
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-slate-300 mb-1">Observações / Histórico</label>
                            <textarea
                                rows={4}
                                value={editObservacoes}
                                onChange={(e) => setEditObservacoes(e.target.value)}
                                placeholder="Ex: Falei com o franqueado João, pediu para retornar na sexta..."
                                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500"
                            />
                        </div>

                        <div className="flex gap-2 pt-2">
                            <button
                                onClick={handleSaveModal}
                                disabled={savingId === editingUnit.id}
                                className="flex-1 py-2 bg-purple-600 hover:bg-purple-500 text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-50"
                            >
                                {savingId === editingUnit.id ? 'Salvando...' : 'Salvar'}
                            </button>
                            <button
                                onClick={() => setEditingUnit(null)}
                                className="px-4 py-2 border border-slate-700 text-slate-300 text-sm rounded-lg hover:bg-slate-800"
                            >
                                Cancelar
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
