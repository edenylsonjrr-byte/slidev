// Regras de conta do painel. Funções puras: recebem os documentos, devolvem números.
// Dinheiro em centavos inteiros, data 'AAAA-MM-DD', mês 'AAAA-MM'.

export const mesDe = data => data.slice(0, 7)
export function somaMes(mes, n) {
  const [a, m] = mes.split('-').map(Number)
  const t = a * 12 + m - 1 + n
  return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}`
}
export function difMes(de, ate) {
  const [a, m] = de.split('-').map(Number)
  const [b, n] = ate.split('-').map(Number)
  return (b - a) * 12 + n - m
}
export function dataNoMes(mes, dia) {
  const [a, m] = mes.split('-').map(Number)
  const fim = new Date(a, m, 0).getDate()
  return `${mes}-${String(Math.min(dia, fim)).padStart(2, '0')}`
}
export const fimDoMes = mes => dataNoMes(mes, 31)
const diaDe = data => Number(data.slice(8))
const soma = (lista, f = x => x.valor) => lista.reduce((t, x) => t + f(x), 0)

/** Divide em parcelas sem perder centavo: a sobra vai nas primeiras. */
export function dividir(valor, n) {
  const base = Math.floor(valor / n)
  const sobra = valor - base * n
  return Array.from({ length: n }, (_, i) => base + (i < sobra
    ? 1
    : 0))
}

export function criarMotor(docs, hoje) {
  const por = k => docs.filter(d => d.k === k)
  const contas = por('conta')
  const cartoes = por('cartao')
  const movs = por('mov')
  const series = por('serie')
  const emprestimos = por('emprestimo')
  const pagamentos = por('pagfat')
  const transfs = por('transf')
  const metas = por('meta')
  const config = docs.find(d => d.k === 'config') || {}
  const mesAtual = mesDe(hoje)
  const contaPrincipal = contas.find(c => c.id === config.principal && !c.arquivada) || contas.find(c => !c.arquivada)
  const conta = id => contas.find(c => c.id === id)
  const cartao = id => cartoes.find(c => c.id === id)
  const comConta = id => (conta(id)
    ? id
    : contaPrincipal?.id)

  // ---------- cartão: ciclo de fechamento ----------
  // Cada mudança de fechamento/vencimento vale dali em diante; compra antiga não troca de fatura.
  const cicloEm = (c, data) => c.ciclos.filter(x => x.de <= data).at(-1) || c.ciclos[0]
  /** Mês de vencimento da fatura em que a compra entra. */
  function mesFatura(c, data) {
    const x = cicloEm(c, data)
    const fecha = diaDe(dataNoMes(mesDe(data), x.fecha))
    const passou = x.noDia
      ? diaDe(data) >= fecha
      : diaDe(data) > fecha
    const mesFecha = somaMes(mesDe(data), passou ? 1 : 0)
    return x.vence > x.fecha
      ? mesFecha
      : somaMes(mesFecha, 1)
  }
  function datasFatura(c, mes) {
    const x = cicloEm(c, fimDoMes(somaMes(mes, -1)))
    return {
      vence: dataNoMes(mes, x.vence),
      fecha: dataNoMes(x.vence > x.fecha
        ? mes
        : somaMes(mes, -1), x.fecha),
    }
  }

  // ---------- recorrência ----------
  /** Ocorrência da série no mês, ou null. */
  function ocorrencia(s, mes) {
    const v = s.vers.filter(x => x.de <= mes).at(-1)
    if (!v || (s.fim && mes > s.fim) || (v.freq === 'anual' && v.mesAnual !== mes.slice(5)))
      return null
    const exc = s.exc?.[mes]
    if (exc?.del)
      return null
    return {
      ...v,
      data: dataNoMes(mes, v.dia),
      baixa: null,
      ...exc,
      tipo: s.tipo,
      ref: { k: 'serie', id: s.id, mes },
      recorrente: true,
    }
  }

  const datas = [
    hoje,
    ...movs.map(m => m.data),
    ...series.map(s => `${s.vers[0].de}-01`),
    ...emprestimos.map(e => (e.credito && e.credito < e.primeira
      ? e.credito
      : e.primeira)),
    ...pagamentos.map(p => `${p.mes}-01`),
  ].map(mesDe).sort()
  const primeiroMes = datas[0]
  function* meses(de, ate) {
    for (let m = de; m <= ate; m = somaMes(m, 1)) yield m
  }

  /** Conta paga adiantada no cartão pode ser de um mês à frente da fatura. */
  const ateSerie = (s, mes) => Object.keys(s.exc || {}).filter(m => s.exc[m].pagoCartao).reduce((a, m) => (m > a
    ? m
    : a), mes)

  // Cada série é varrida uma vez por mês pedido; guardamos o resultado.
  const memo = new Map()
  const guardar = (chave, f) => {
    if (!memo.has(chave))
      memo.set(chave, f())
    return memo.get(chave)
  }

  // ---------- eventos de conta (nunca itens de cartão) ----------
  const eventosConta = mes => guardar(`e${mes}`, () => {
    const lista = []
    for (const m of movs) {
      if (!m.cartao && mesDe(m.data) === mes) {
        lista.push({
          ...m,
          ref: { k: 'mov', id: m.id },
        })
      }
    }
    for (const s of series) {
      const o = ocorrencia(s, mes)
      if (o && !o.cartao)
        lista.push(o)
    }
    for (const e of emprestimos) {
      if (e.credito && mesDe(e.credito) === mes) {
        lista.push({
          tipo: 'receita',
          desc: `${e.nome} (dinheiro recebido)`,
          valor: e.valor,
          data: e.credito,
          cat: 'Empréstimo',
          conta: e.conta,
          baixa: { data: e.credito, conta: e.conta },
          ref: { k: 'emprestimo', id: e.id },
        })
      }
      const i = difMes(mesDe(e.primeira), mes)
      if (i >= 0 && i < e.n)
        lista.push(parcelaEmprestimo(e, i))
    }
    return lista.map(x => ({
      ...x,
      conta: comConta(x.conta),
    })).sort((a, b) => a.data.localeCompare(b.data))
  })
  function parcelaEmprestimo(e, i) {
    return {
      tipo: 'despesa',
      desc: e.nome,
      valor: e.parcela,
      data: dataNoMes(somaMes(mesDe(e.primeira), i), diaDe(e.primeira)),
      cat: 'Empréstimos',
      conta: e.conta,
      parcela: `${i + 1}/${e.n}`,
      baixa: e.pagas?.[i] || null,
      ref: { k: 'emprestimo', id: e.id, i },
    }
  }

  // ---------- faturas ----------
  /** Compras e parcelas que caem na fatura com vencimento em `mes`. Estorno entra negativo. */
  const itensFatura = (cid, mes) => guardar(`f${cid}${mes}`, () => {
    const c = cartao(cid)
    if (!c)
      return []
    const lista = []
    const por1 = (x) => {
      const n = x.parcelas || 1
      const i = difMes(mesFatura(c, x.data), mes)
      if (i < 0 || i >= n)
        return
      const sinal = x.tipo === 'receita'
        ? -1
        : 1
      lista.push({
        ...x,
        tipo: 'despesa',
        estorno: sinal < 0,
        valor: sinal * dividir(x.valor, n)[i],
        valorCompra: x.valor,
        parcela: n > 1
          ? `${i + 1}/${n}`
          : '',
        quitado: !!x.quit && mes <= x.quit,
      })
    }
    for (const m of movs) {
      if (m.cartao === cid) {
        por1({
          ...m,
          ref: { k: 'mov', id: m.id },
        })
      }
    }
    for (const s of series) {
      for (const m of meses(s.vers[0].de, ateSerie(s, mes))) {
        const o = ocorrencia(s, m)
        if (o?.cartao === cid)
          por1(o)
      }
    }
    return lista.sort((a, b) => a.data.localeCompare(b.data))
  })

  /** Total, já pago e falta pagar: três números que nunca se misturam. */
  function fatura(cid, mes) {
    let credito = 0
    for (const m of meses(primeiroMes, mes)) {
      const itens = itensFatura(cid, m)
      const pgs = pagamentos.filter(p => p.cartao === cid && p.mes === m)
      const total = soma(itens)
      const pago = soma(pgs) + soma(itens.filter(i => i.quitado))
      const saldo = total - pago - credito
      if (m === mes) {
        const falta = Math.max(0, saldo)
        const d = datasFatura(cartao(cid), mes)
        const status = !itens.length
          ? 'vazia'
          : falta === 0
            ? 'paga'
            : d.vence < hoje
              ? 'atrasada'
              : hoje < d.fecha
                ? 'aberta'
                : 'fechada'
        return {
          cartao: cid,
          mes,
          itens,
          pagamentos: pgs,
          total,
          pago,
          credito,
          falta,
          status,
          ...d,
        }
      }
      credito = Math.max(0, -saldo)
    }
    return {
      cartao: cid,
      mes,
      itens: [],
      pagamentos: [],
      total: 0,
      pago: 0,
      credito: 0,
      falta: 0,
      status: 'vazia',
      ...datasFatura(cartao(cid), mes),
    }
  }
  const faturasDoMes = mes => cartoes.map(c => fatura(c.id, mes)).filter(f => f.itens.length)

  /** Limite ocupado: compras já feitas (com todas as parcelas) menos o que já foi pago. */
  function limiteUsado(cid) {
    const sinal = x => (x.tipo === 'receita'
      ? -x.valor
      : x.valor)
    let t = soma(movs.filter(m => m.cartao === cid && m.data <= hoje), sinal)
    for (const s of series) {
      for (const m of meses(s.vers[0].de, ateSerie(s, mesAtual))) {
        const o = ocorrencia(s, m)
        if (o?.cartao === cid && o.data <= hoje)
          t += sinal(o)
      }
    }
    t -= soma(pagamentos.filter(p => p.cartao === cid))
    for (const m of movs) {
      if (m.cartao === cid && m.quit) {
        const ini = mesFatura(cartao(cid), m.data)
        t -= soma(dividir(m.valor, m.parcelas || 1).filter((_, i) => somaMes(ini, i) <= m.quit), x => x)
      }
    }
    return Math.max(0, t)
  }

  // ---------- caixa: só o que realmente mexeu na conta ----------
  const caixa = guardar('caixa', () => {
    const l = []
    const add = (x, valor, extra = {}) => l.push({
      data: x.data,
      conta: comConta(x.conta),
      valor,
      ...extra,
    })
    const ultimo = [
      mesAtual,
      ...movs.map(m => mesDe(m.data)),
      ...series.flatMap(s => Object.keys(s.exc || {})),
      ...emprestimos.flatMap(e => Object.keys(e.pagas || {}).map(i => somaMes(mesDe(e.primeira), Number(i)))),
    ].sort().at(-1)
    for (const m of meses(primeiroMes, ultimo)) {
      for (const e of eventosConta(m)) {
        if (e.baixa && !e.baixa.historica) {
          add(e.baixa, e.tipo === 'receita'
            ? e.valor
            : -e.valor, {
            desc: e.desc,
            parcela: e.parcela,
            pix: e.pix,
            dest: e.dest,
            tipo: e.tipo,
            ref: e.ref,
          })
        }
      }
    }
    for (const p of pagamentos) {
      if (!p.historica) {
        add(p, -p.valor, {
          desc: `Pagamento de fatura ${cartao(p.cartao)?.nome || ''}`.trim(),
          tipo: 'fatura',
          ref: { k: 'pagfat', id: p.id },
        })
      }
    }
    for (const t of transfs) {
      add({ data: t.data, conta: t.de }, -t.valor, {
        desc: `Transferência para ${conta(t.para)?.nome || 'outra conta'}`,
        tipo: 'transf',
        ref: { k: 'transf', id: t.id },
      })
      add({ data: t.data, conta: t.para }, t.valor, {
        desc: `Transferência de ${conta(t.de)?.nome || 'outra conta'}`,
        tipo: 'transf',
        ref: { k: 'transf', id: t.id },
      })
    }
    return l.sort((a, b) => a.data.localeCompare(b.data))
  })
  const extrato = (cid, mes) => caixa.filter(l => l.conta === cid && mesDe(l.data) === mes)
  const saldoConta = (cid, ate = hoje) => conta(cid).inicial + soma(caixa.filter(l => l.conta === cid && l.data <= ate))
  const saldoTotal = (ate = hoje) => soma(contas, c => saldoConta(c.id, ate))

  // ---------- previsão ----------
  /** Tudo que ainda vai entrar ou sair até o fim do mês, atrasados inclusos. Fatura entra só pelo que falta pagar. */
  const pendentes = ate => guardar(`p${ate}`, () => {
    const l = []
    for (const m of meses(primeiroMes, ate)) {
      l.push(...eventosConta(m).filter(e => !e.baixa))
      for (const f of faturasDoMes(m)) {
        if (f.falta > 0) {
          l.push({
            tipo: 'despesa',
            desc: `Fatura ${cartao(f.cartao).nome}`,
            valor: f.falta,
            data: f.vence,
            conta: comConta(cartao(f.cartao).conta),
            ref: { k: 'fatura', id: f.cartao, mes: m },
          })
        }
      }
    }
    return l.sort((a, b) => a.data.localeCompare(b.data))
  })
  function saldoNoMes(cid, mes) {
    if (mes < mesAtual)
      return saldoConta(cid, fimDoMes(mes))
    return saldoConta(cid, fimDoMes(mes)) + soma(pendentes(mes).filter(p => p.conta === cid), p => (p.tipo === 'receita'
      ? p.valor
      : -p.valor))
  }
  const previsao = mes => soma(contas, c => saldoNoMes(c.id, mes))

  // ---------- totais do mês ----------
  function totais(mes) {
    const ev = eventosConta(mes)
    const itens = cartoes.flatMap(c => itensFatura(c.id, mes))
    const despesas = [
      ...ev.filter(e => e.tipo === 'despesa'),
      ...itens,
    ]
    const receitas = ev.filter(e => e.tipo === 'receita')
    const porCat = {}
    for (const d of despesas) porCat[d.cat || 'Sem categoria'] = (porCat[d.cat || 'Sem categoria'] || 0) + d.valor
    return {
      despesas,
      receitas,
      despesa: soma(despesas),
      receita: soma(receitas),
      cartao: soma(itens),
      categorias: Object.entries(porCat).sort((a, b) => b[1] - a[1]),
    }
  }

  // ---------- renda fixa, metas e simulador ----------
  /** Renda fixa = receitas recorrentes mensais ativas no mês. */
  const rendaFixa = mes => soma(series.filter(s => s.tipo === 'receita'), (s) => {
    const o = ocorrencia(s, mes)
    return o && o.freq !== 'anual' && !o.cartao
      ? o.valor
      : 0
  })
  const metaMensal = (m, mes = mesAtual) => {
    const falta = Math.max(0, m.alvo - m.guardado)
    return Math.ceil(falta / Math.max(1, difMes(mes, m.prazo)))
  }
  const avulsa = d => !d.recorrente && d.ref.k === 'mov' && !d.parcela
  /** Média dos gastos avulsos nos 3 últimos meses fechados que têm algum lançamento. */
  function mediaVariavel() {
    const v = [1, 2, 3].map(n => totais(somaMes(mesAtual, -n))).filter(t => t.despesas.length)
    return v.length
      ? Math.round(soma(v, t => soma(t.despesas.filter(avulsa))) / v.length)
      : 0
  }

  /**
   * Simula uma compra. `compra`: { valor, data, cartao?, conta?, parcelas }.
   * Inviável: estoura o limite ou deixa o caixa negativo. Arriscado: tira dinheiro das metas
   * ou compromete 80% ou mais da renda fixa. Aceitável: o resto.
   */
  function simular(compra) {
    const renda = rendaFixa(somaMes(mesAtual, 1)) || rendaFixa(mesAtual)
    if (!renda)
      return { veredito: 'sem-renda' }
    const c = compra.cartao && cartao(compra.cartao)
    const n = c
      ? compra.parcelas || 1
      : 1
    const ini = c
      ? mesFatura(c, compra.data)
      : mesDe(compra.data)
    const parcelas = dividir(compra.valor, n)
    const media = mediaVariavel()
    const guardado = soma(metas, m => m.guardado)
    const linhas = []
    let caixaMes = 0
    let gastoCaixa = 0
    for (const mes of meses(mesAtual, somaMes(ini, n - 1))) {
      const t = totais(mes)
      const jaAvulso = soma(t.despesas.filter(avulsa))
      const extra = Math.max(0, media - jaAvulso)
      const rendaMes = mes === mesAtual
        ? renda
        : rendaFixa(mes)
      const antes = t.despesa + extra
      caixaMes = mes === mesAtual
        ? previsao(mes) - extra
        : caixaMes + rendaMes - antes
      const p = parcelas[difMes(ini, mes)] || 0
      gastoCaixa += p
      const metasMes = soma(metas.filter(m => m.prazo > mes || m.prazo === mesAtual), m => metaMensal(m))
      const folga = rendaMes - antes - metasMes
      linhas.push({
        mes,
        renda: rendaMes,
        antes,
        parcela: p,
        sobra: rendaMes - antes - p,
        metas: metasMes,
        folga,
        caixaAntes: caixaMes,
        caixa: caixaMes - gastoCaixa,
      })
    }
    const comParcela = linhas.filter(l => l.parcela > 0)
    // Dinheiro que não é de meta nenhuma cobre a compra primeiro; só o que passar disso sai das metas.
    const livre = Math.max(0, linhas[0].caixaAntes - guardado)
    const passou = soma(comParcela, l => Math.max(0, l.parcela - Math.max(0, l.folga)))
    const tirado = metas.length
      ? Math.max(0, passou - livre)
      : 0
    const necessidade = soma(metas, m => metaMensal(m))
    const impacto = metas.filter(m => m.alvo > m.guardado).map((m) => {
      const porMes = metaMensal(m)
      const parte = necessidade
        ? Math.round(tirado * porMes / necessidade)
        : 0
      return {
        id: m.id,
        nome: m.nome,
        parte,
        pct: Math.round(parte / (m.alvo - m.guardado) * 100),
        atraso: Math.ceil(parte / porMes),
      }
    })
    const pico = comParcela.reduce((a, l) => ((l.antes + l.parcela) / (l.renda || 1) > (a.antes + a.parcela) / (a.renda || 1)
      ? l
      : a))
    const pct = x => (pico.renda
      ? Math.round(x / pico.renda * 100)
      : 100)
    const disponivel = c
      ? c.limite - limiteUsado(c.id)
      : null
    const piorCaixa = linhas.reduce((a, l) => (l.caixa < a.caixa
      ? l
      : a))
    const motivos = []
    if (c && compra.valor > disponivel)
      motivos.push({ nivel: 2, tipo: 'limite', falta: compra.valor - disponivel })
    if (piorCaixa.caixa < 0) {
      motivos.push({
        nivel: 2,
        tipo: 'caixa',
        mes: piorCaixa.mes,
        valor: piorCaixa.caixa,
        jaEra: piorCaixa.caixaAntes < 0,
      })
    }
    if (tirado > 0)
      motivos.push({ nivel: 1, tipo: 'metas', valor: tirado })
    if (pct(pico.antes + pico.parcela) >= 80)
      motivos.push({ nivel: 1, tipo: 'renda', mes: pico.mes })
    const nivel = Math.max(0, ...motivos.map(m => m.nivel))
    return {
      veredito: ['aceitavel', 'arriscado', 'inviavel'][nivel],
      motivos,
      linhas,
      impacto,
      renda,
      media,
      pctAntes: pct(pico.antes),
      pctDepois: pct(pico.antes + pico.parcela),
      pico: pico.mes,
      parcela: parcelas[0],
      parcelas: n,
      primeiraFatura: ini,
    }
  }

  return {
    hoje,
    mesAtual,
    contas,
    cartoes,
    series,
    emprestimos,
    metas,
    movs,
    pagamentos,
    config,
    contaPrincipal,
    conta,
    cartao,
    cicloEm,
    mesFatura,
    datasFatura,
    ocorrencia,
    eventosConta,
    parcelaEmprestimo,
    itensFatura,
    fatura,
    faturasDoMes,
    limiteUsado,
    extrato,
    saldoConta,
    saldoTotal,
    saldoNoMes,
    pendentes,
    previsao,
    totais,
    rendaFixa,
    metaMensal,
    simular,
  }
}

// ---------- edição de recorrência ----------
const CAMPOS = [
  'desc',
  'valor',
  'cat',
  'sub',
  'conta',
  'cartao',
  'pix',
  'dest',
  'dia',
  'freq',
  'mesAnual',
]
const campos = o => Object.fromEntries(CAMPOS.map(c => [c, o[c] ?? null]))

/** Mês fechado = já passou. Recorrência em mês fechado não se edita nem se apaga. */
export const mesFechado = (mes, hoje) => mes < mesDe(hoje)
function barrar(mes, hoje) {
  if (mesFechado(mes, hoje))
    throw new Error('Este mês já fechou e não muda. Edite a partir do mês atual.')
}

/** `novo` traz os campos da ocorrência; `alcance` é 'so' ou 'proximas'. Devolve a série nova. */
export function editarSerie(serie, mes, novo, alcance, hoje) {
  barrar(mes, hoje)
  const s = structuredClone(serie)
  s.exc ||= {}
  if (alcance === 'so') {
    const { dia, freq, mesAnual, ...resto } = campos(novo)
    s.exc[mes] = {
      ...s.exc[mes],
      ...resto,
      data: dataNoMes(mes, dia),
    }
    return s
  }
  congelar(s, mes)
  s.vers = [
    ...s.vers.filter(v => v.de < mes),
    {
      ...campos(novo),
      de: mes,
    },
  ]
  if (s.exc[mes]) {
    const baixa = s.exc[mes].baixa
    if (baixa)
      s.exc[mes] = { baixa }
    else delete s.exc[mes]
  }
  return s
}
/** Devolve a série encerrada/sem a ocorrência, ou null se não sobrou nada. */
export function apagarSerie(serie, mes, alcance, hoje) {
  barrar(mes, hoje)
  const s = structuredClone(serie)
  s.exc ||= {}
  if (alcance === 'so') {
    s.exc[mes] = { del: true }
    return s
  }
  if (mes <= s.vers[0].de)
    return null
  s.fim = somaMes(mes, -1)
  return s
}
// Ocorrência futura já paga ou paga no cartão guarda os valores de quando foi paga; o resto segue a versão nova.
function congelar(s, mes) {
  for (const [m, e] of Object.entries(s.exc)) {
    if (m <= mes || e.del)
      continue
    if (e.baixa || e.pagoCartao) {
      const v = s.vers.filter(x => x.de <= m).at(-1)
      const { dia, freq, mesAnual, ...resto } = campos(v)
      s.exc[m] = {
        data: dataNoMes(m, v.dia),
        ...resto,
        ...e,
      }
    }
    else { delete s.exc[m] }
  }
}
