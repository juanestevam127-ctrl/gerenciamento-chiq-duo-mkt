import { NextRequest, NextResponse } from 'next/server';
import { nocodb } from '@/lib/nocodb';

export const dynamic = 'force-dynamic';

export async function GET() {
    try {
        const unidades = await nocodb.unidades.list();
        return NextResponse.json(unidades);
    } catch (error: any) {
        console.error('Error fetching unidades:', error);
        return NextResponse.json(
            { error: 'Erro ao buscar unidades', details: error.message },
            { status: 500 }
        );
    }
}

export async function PATCH(request: NextRequest) {
    try {
        const body = await request.json();
        const { id, status, ultimo_contato, proximo_followup, observacoes, telefone } = body;

        if (!id) {
            return NextResponse.json({ error: 'ID da unidade é obrigatório' }, { status: 400 });
        }

        await nocodb.unidades.update(id, {
            status,
            ultimo_contato,
            proximo_followup,
            observacoes,
            telefone,
        });

        return NextResponse.json({ success: true });
    } catch (error: any) {
        console.error('Error updating unidade:', error);
        return NextResponse.json(
            { error: 'Erro ao atualizar unidade', details: error.message },
            { status: 500 }
        );
    }
}
