import { NextResponse } from 'next/server';
import { nocodb } from '@/lib/nocodb';
import { UnidadeProspeccao } from '@/types/database';

export const dynamic = 'force-dynamic';

const ESTADOS = [
    'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO',
    'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI',
    'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
];

const KEY_CIDADES = 'cff6872cbdef2dcf71b161ff88965467';
const KEY_FRANQUIAS = 'f49ab097bcb1168cf755ad28dd8349c7';

async function fetchJsonSafe(url: string): Promise<any> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
        const res = await fetch(url, {
            headers: {
                'User-Agent': 'PostmanRuntime/7.43.0',
                'Accept': 'application/json',
            },
            signal: controller.signal,
            cache: 'no-store',
        });
        if (!res.ok) return null;
        return await res.json();
    } catch {
        return null;
    } finally {
        clearTimeout(timeout);
    }
}

export async function POST() {
    try {
        // 1. Buscar todas as cidades dos 27 estados em lotes de 5 estados
        const allCities: { cidade: string; estado: string; codigoIbge: string }[] = [];
        for (let i = 0; i < ESTADOS.length; i += 5) {
            const batch = ESTADOS.slice(i, i + 5);
            const results = await Promise.all(
                batch.map(sigla =>
                    fetchJsonSafe(`https://rust.apte.com.br/ITFWebServiceSiteChiquinho/cidade/${sigla}?key=${KEY_CIDADES}`)
                )
            );
            for (const list of results) {
                if (Array.isArray(list)) {
                    for (const item of list) {
                        if (item?.codigoIbge) {
                            allCities.push({
                                cidade: String(item.cidade || ''),
                                estado: String(item.estado || ''),
                                codigoIbge: String(item.codigoIbge),
                            });
                        }
                    }
                }
            }
        }

        // 2. Buscar franquias de cada cidade em lotes de 15 cidades
        const foundUnitsMap = new Map<string, Partial<UnidadeProspeccao>>();
        for (let i = 0; i < allCities.length; i += 15) {
            const batch = allCities.slice(i, i + 15);
            const results = await Promise.all(
                batch.map(async (city) => {
                    const data = await fetchJsonSafe(
                        `https://rust.apte.com.br/ITFWebServiceSiteChiquinho/franquia/${city.codigoIbge}?key=${KEY_FRANQUIAS}`
                    );
                    return { city, data };
                })
            );

            for (const { city, data } of results) {
                if (Array.isArray(data)) {
                    for (const f of data) {
                        const codigo = String(f.codigo || `${city.codigoIbge}-${f.nome || ''}`).trim();
                        if (!codigo || foundUnitsMap.has(codigo)) continue;
                        foundUnitsMap.set(codigo, {
                            codigo,
                            nome: String(f.nome || '').trim(),
                            cidade: city.cidade,
                            estado: city.estado,
                            endereco: [f.endereco, f.cep ? `CEP: ${f.cep}` : ''].filter(Boolean).join(' - '),
                            telefone: f.telefone ? String(f.telefone).trim() : undefined,
                            status: 'nao_contatado',
                        });
                    }
                }
            }
        }

        // 3. Comparar com o que já existe no NocoDB para inserir apenas unidades novas
        const existing = await nocodb.unidades.list();
        const existingCodes = new Set(existing.map(u => String(u.codigo).trim()));

        const toInsert: Partial<UnidadeProspeccao>[] = [];
        foundUnitsMap.forEach((unit, code) => {
            if (!existingCodes.has(code)) {
                toInsert.push(unit);
            }
        });

        let insertedCount = 0;
        if (toInsert.length > 0) {
            insertedCount = await nocodb.unidades.createMany(toInsert);
        }

        return NextResponse.json({
            success: true,
            totalFound: foundUnitsMap.size,
            alreadyExisting: existing.length,
            insertedCount,
        });
    } catch (error: any) {
        console.error('Error syncing unidades:', error);
        return NextResponse.json(
            { error: 'Erro ao sincronizar unidades', details: error.message },
            { status: 500 }
        );
    }
}
