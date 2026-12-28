// Dados de demonstração, montados em volta da data de hoje. Ficam só na memória: nunca são gravados.
import { criarMotor, dataNoMes, fimDoMes, mesDe, somaMes } from './motor.js'

export function exemplo(hoje) {
  const atual = mesDe(hoje)
  const inicio = somaMes(atual, -5)
  const mes = n => somaMes(atual, n)
  const outroDia = (n) => {
    const [a, m, d] = hoje.split('-').map(Number)
    return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10)
  }
  const docs = [
    {
      k: 'config',
      id: 'config',
      principal: 'caixa',
      nome: 'Denilson',
    },
  ]
  const conta = (id, nome, banco, especie, cor, inicial) => docs.push({
    k: 'conta',
    id,
    nome,
    banco,
    especie,
    cor,
    inicial,
    desde: `${inicio}-01`,
  })
  conta('caixa', 'Caixa Poupança', 'Caixa', 'Poupança', '#005ca9', 184000)
  conta('inter', 'Inter', 'Inter', 'Conta corrente', '#ff7a00', 150000)
  conta('nubank', 'Nubank', 'Nubank', 'Conta corrente', '#820ad1', 41000)
  conta('carteira', 'Carteira', 'Dinheiro em mãos', 'Carteira', '#8b5cf6', 32000)

  const cartao = (id, nome, final, cor, limite, fecha, vence, paga) => docs.push({
    k: 'cartao',
    id,
    nome,
    final,
    cor,
    limite,
    conta: paga,
    ciclos: [
      {
        de: '2000-01-01',
        fecha,
        vence,
        noDia: false,
      },
    ],
  })
  cartao('c-inter', 'Inter', '1022', '#ff7a00', 600000, 3, 10, 'inter')
  cartao('c-nubank', 'Nubank', '4471', '#820ad1', 350000, 25, 5, 'nubank')

  // Contas fixas: o que venceu entra pago, menos a que ficou de propósito em atraso.
  const fixa = (id, tipo, desc, valor, d, cat, sub, onde, extra = {}) => {
    const s = {
      k: 'serie',
      id,
      tipo,
      exc: {},
      vers: [
        {
          de: inicio,
          desc,
          valor,
          dia: d,
          freq: 'mensal',
          mesAnual: '01',
          cat,
          sub,
          conta: null,
          cartao: null,
          pix: false,
          dest: '',
          ...onde,
          ...extra,
        },
      ],
    }
    for (let m = inicio; onde.conta && m <= atual; m = somaMes(m, 1)) {
      const data = dataNoMes(m, d)
      if (data < hoje) {
        s.exc[m] = {
          baixa: { data, conta: onde.conta, historica: false },
        }
      }
    }
    docs.push(s)
  }
  const de = conta => ({ conta })
  const no = cartao => ({ cartao })
  fixa('salario1', 'receita', '1ª quinzena', 250000, 5, 'Salário', 'Mensal', de('caixa'))
  fixa('salario2', 'receita', '2ª quinzena', 250000, 20, 'Salário', 'Mensal', de('caixa'))
  fixa('aluguel', 'despesa', 'Aluguel', 115000, 10, 'Moradia', 'Aluguel', de('caixa'), { pix: true, dest: 'Imobiliária Lar' })
  fixa('luz', 'despesa', 'Conta de luz', 14870, 14, 'Moradia', 'Luz', de('caixa'))
  fixa('internet', 'despesa', 'Internet', 9990, 18, 'Moradia', 'Internet', de('caixa'))
  fixa('academia', 'despesa', 'Academia', 8990, 8, 'Saúde', 'Academia', de('inter'))
  fixa('streaming', 'despesa', 'Streaming de filmes', 4490, 12, 'Assinaturas', 'Streaming', no('c-nubank'))
  fixa('musica', 'despesa', 'Streaming de música', 2390, 7, 'Assinaturas', 'Streaming', no('c-nubank'))
  fixa('celular', 'despesa', 'Plano do celular', 5490, 15, 'Assinaturas', 'Celular', no('c-inter'))

  let n = 0
  const mov = (tipo, desc, valor, data, cat, sub, onde, extra = {}) => docs.push({
    k: 'mov',
    id: `ex${++n}`,
    tipo,
    desc,
    valor,
    data,
    cat,
    sub,
    conta: null,
    cartao: null,
    pix: false,
    dest: '',
    parcelas: 1,
    baixa: onde.conta
      ? { data, conta: onde.conta, historica: false }
      : null,
    ...onde,
    ...extra,
  })
  // Cada mês muda um pouco, sempre do mesmo jeito, para a comparação ter o que mostrar.
  const varia = [0.82, 1.18, 0.94, 1.3, 0.88, 1]
  for (let i = 0; i < 6; i++) {
    const m = mes(i - 5)
    const gasto = (d, ...resto) => {
      const data = dataNoMes(m, d)
      if (data <= hoje)
        mov('despesa', resto[0], Math.round(resto[1] * varia[i]), data, ...resto.slice(2))
    }
    gasto(3, 'Mercado do mês', 38640, 'Alimentação', 'Mercado', no('c-inter'))
    gasto(6, 'Padaria', 3280, 'Alimentação', 'Padaria', de('nubank'), { pix: true, dest: 'Padaria Real' })
    gasto(9, 'Farmácia', 6745, 'Saúde', 'Farmácia', no('c-nubank'))
    gasto(11, 'Corridas de aplicativo', 7420, 'Transporte', 'Aplicativo', no('c-inter'))
    gasto(16, 'Hortifruti', 11290, 'Alimentação', 'Mercado', de('nubank'), { pix: true, dest: 'Hortifruti Central' })
    gasto(17, 'Combustível', 18000, 'Transporte', 'Combustível', no('c-inter'))
    gasto(21, 'Jantar', 12650, 'Alimentação', 'Restaurante', no('c-nubank'))
    gasto(19, 'Hambúrguer', 9800, 'Fast food', 'Hambúrguer', de('nubank'))
    gasto(23, 'Pizza', 7450, 'Fast food', 'Pizza', de('nubank'))
    gasto(24, 'Lanche', 2850, 'Alimentação', 'Padaria', de('carteira'))
    for (const [para, valor, d] of [
      ['inter', 105000, '06'],
      ['nubank', 66000, '05'],
    ]) {
      if (`${m}-${d}` <= hoje) {
        docs.push({
          k: 'transf',
          id: `tr${para}${i}`,
          de: 'caixa',
          para,
          valor,
          data: `${m}-${d}`,
        })
      }
    }
  }
  mov('despesa', 'Notebook', 329900, dataNoMes(mes(-3), 12), 'Compras', 'Eletrônicos', no('c-inter'), { parcelas: 10 })
  mov('despesa', 'Tênis de corrida', 44990, dataNoMes(mes(-1), 19), 'Compras', 'Roupas', no('c-nubank'), { parcelas: 4 })
  mov('despesa', 'Geladeira', 218000, dataNoMes(mes(-4), 8), 'Compras', 'Casa', no('c-inter'), { parcelas: 12 })
  mov('receita', 'Freela de edição', 42000, dataNoMes(mes(-1), 22), 'Trabalho extra', 'Freela', de('nubank'), { pix: true, dest: 'Estúdio Norte' })
  // Sempre há algo em aberto, seja qual for o dia em que a demonstração for vista.
  const logo = outroDia(2) > fimDoMes(atual)
    ? fimDoMes(atual)
    : outroDia(2)
  mov('despesa', 'Presente de aniversário', 12000, outroDia(-1), 'Compras', 'Presentes', de('nubank'), { baixa: null })
  mov('despesa', 'Consulta no dentista', 22000, logo, 'Saúde', 'Consulta', de('caixa'), { baixa: null })
  mov('receita', 'Freela de vídeo', 65000, logo, 'Trabalho extra', 'Freela', de('nubank'), { pix: true, dest: 'Estúdio Norte', baixa: null })

  const pagas = {}
  for (let i = 0; dataNoMes(mes(i - 5), 15) < hoje; i++) {
    pagas[i] = {
      data: dataNoMes(mes(i - 5), 15),
      conta: 'caixa',
      historica: false,
      valor: 28900,
    }
  }
  docs.push(
    {
      k: 'emprestimo',
      id: 'emp',
      nome: 'Empréstimo pessoal',
      conta: 'caixa',
      valor: 300000,
      parcela: 28900,
      n: 12,
      primeira: dataNoMes(inicio, 15),
      credito: null,
      pagas,
    },
    {
      k: 'teto',
      id: 'teto1',
      cat: 'Fast food',
      valor: 15000,
    },
    {
      k: 'teto',
      id: 'teto2',
      cat: 'Compras',
      valor: 100000,
    },
    {
      k: 'meta',
      id: 'meta1',
      nome: 'Entrada da moto',
      alvo: 500000,
      guardado: 192000,
      aporte: 36000,
    },
    {
      k: 'meta',
      id: 'meta2',
      nome: 'Reserva de emergência',
      alvo: 900000,
      guardado: 255000,
      aporte: 30000,
    },
  )

  // Fatura vencida entra paga pela conta de cada cartão.
  const M = criarMotor(docs, hoje)
  for (const c of M.cartoes) {
    for (let m = inicio; m <= atual; m = somaMes(m, 1)) {
      const f = M.fatura(c.id, m)
      if (f.falta && f.vence < hoje) {
        docs.push({
          k: 'pagfat',
          id: `pf-${c.id}-${m}`,
          cartao: c.id,
          mes: m,
          valor: f.falta,
          data: f.vence,
          conta: c.conta,
          historica: false,
          pix: false,
        })
      }
    }
  }
  return docs
}
