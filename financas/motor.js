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

// Limite sugerido por classificação, em % da renda fixa. Vale até a pessoa definir o dela.
export const SUGESTAO = {
  'Moradia': 30,
  'Alimentação': 15,
  'Transporte': 10,
  'Saúde': 8,
  'Educação': 8,
  'Compras': 8,
  'Lazer': 6,
  'Família': 5,
  'Fast food': 4,
  'Assinaturas': 4,
  'Outros': 2,
}
export const mesmaCat = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase()

export function criarMotor(docs, hoje) {
  const por = k => docs.filter(d => d.k === k)
  const contas = por('conta')
  const cartoes = por('cartao')
  const movs = por('mov')
  const series = por('serie')
  const emprestimos = por('emprestimo')
  const pagamentos = por('pagfat')
  const transfs = por('transf')
  // Com aporte definido, o prazo é consequência dele. Metas antigas só têm prazo.
  const metas = por('meta').map(x => (x.aporte == null
    ? x
    : {
        ...x,
        prazo: somaMes(mesDe(hoje), x.aporte
          ? Math.ceil(Math.max(0, x.alvo - x.guardado) / x.aporte)
          : 0),
      }))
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
    const exc = s.exc?.[mes]
    // Depois do fim só aparece o que já tinha sido pago antes de encerrar.
    if (exc?.del || (s.fim && mes > s.fim && !exc))
      return null
    if (!v || (v.freq === 'anual' && v.mesAnual !== mes.slice(5)))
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
      valor: e.pagas?.[i]?.valor ?? e.parcela,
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
        const quitada = o?.quit && mesFatura(cartao(cid), o.data) <= o.quit
        if (o?.cartao === cid && o.data <= hoje && !quitada)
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
    if (m.aporte != null)
      return Math.min(falta, m.aporte)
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
   * Quanto dá para guardar por mês sem mexer em contas, faturas e gastos do dia a dia.
   * Olha os próximos 6 meses: guarda no máximo 80% da sobra média e nunca deixa o saldo negativo.
   */
  function aporteSeguro() {
    const meses6 = [1, 2, 3, 4, 5, 6].map(n => somaMes(mesAtual, n))
    const media = mediaVariavel()
    const falta = t => Math.max(0, media - soma(t.despesas.filter(avulsa)))
    const linhas = meses6.map((mes) => {
      const t = totais(mes)
      return {
        mes,
        renda: rendaFixa(mes),
        faturas: t.cartao,
        contas: t.despesa - t.cartao,
        avulsos: falta(t),
      }
    })
    if (!linhas.some(l => l.renda))
      return null
    const porMes = k => Math.round(soma(linhas, l => l[k]) / linhas.length)
    const r = {
      renda: porMes('renda'),
      contas: porMes('contas'),
      faturas: porMes('faturas'),
      avulsos: porMes('avulsos'),
    }
    r.sobra = r.renda - r.contas - r.faturas - r.avulsos
    let caixa = previsao(mesAtual) - falta(totais(mesAtual))
    let teto = caixa < 0
      ? 0
      : Infinity
    let aperto = mesAtual
    linhas.forEach((l, i) => {
      caixa += l.renda - l.contas - l.faturas - l.avulsos
      if (caixa / (i + 1) < teto) {
        teto = caixa / (i + 1)
        aperto = l.mes
      }
    })
    const seguro = r.sobra * 0.8
    r.aperto = teto < seguro
      ? aperto
      : null
    // Arredonda para baixo, de dez em dez reais.
    r.valor = Math.max(0, Math.floor(Math.min(seguro, teto) / 1000) * 1000)
    return r
  }

  /**
   * Gasto de cada classificação contra o limite dela. `livre` é o que ainda dá para gastar no mês inteiro:
   * renda fixa menos o que já foi gasto, o que ainda vence e o aporte das metas, sem passar do saldo previsto.
   */
  function orcamento(mes) {
    const t = totais(mes)
    const renda = rendaFixa(mes)
    const livre = renda
      ? Math.max(0, Math.min(renda - t.despesa - soma(metas, x => metaMensal(x)), previsao(mes)))
      : null
    const tetos = por('teto')
    const gastos = [
      ...t.categorias.filter(([, v]) => v > 0),
      ...tetos.filter(x => !t.categorias.some(([cat, v]) => v > 0 && mesmaCat(cat, x.cat))).map(x => [x.cat, 0]),
    ]
    const itens = gastos.map(([cat, gasto]) => {
      const meu = tetos.find(x => mesmaCat(x.cat, cat))
      const teto = meu?.valor || Math.round(renda * (SUGESTAO[cat] || 0) / 100)
      const resta = teto - gasto
      return {
        cat,
        id: meu?.id,
        gasto,
        teto,
        resta,
        pode: livre === null
          ? resta
          : Math.min(resta, livre),
        nivel: !teto
          ? null
          : resta <= 0
            ? 'ruim'
            : gasto >= teto * 0.8
              ? 'atencao'
              : 'bom',
      }
    })
    return { renda, livre, itens }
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
    aporteSeguro,
    orcamento,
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
    return moverBaixa(s, mes, novo)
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
  return moverBaixa(s, mes, novo)
}
/** Ocorrência já paga segue a conta nova; no cartão quem paga é a fatura. */
function moverBaixa(s, mes, novo) {
  const b = s.exc[mes]?.baixa
  if (b) {
    s.exc[mes].baixa = novo.cartao
      ? null
      : { ...b, conta: novo.conta }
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
  congelar(s, mes)
  delete s.exc[mes]
  if (mes <= s.vers[0].de && Object.values(s.exc).every(e => e.del))
    return null
  const fim = somaMes(mes, -1)
  s.fim = s.fim && s.fim < fim
    ? s.fim
    : fim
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

// ---------- montagem dos documentos ----------
export function centavos(t, { zero = false, negativo = false } = {}) {
  let s = String(t ?? '').replace(/[R$\s]/g, '')
  if (s.includes(','))
    s = s.replace(/\./g, '').replace(',', '.')
  else if (!/^-?\d+\.\d{1,2}$/.test(s))
    s = s.replace(/\./g, '')
  const v = Math.round(Number(s) * 100)
  if (!s || !/^-?\d+(?:\.\d+)?$/.test(s) || (!zero && v === 0) || (!negativo && v < 0) || Math.abs(v) > 1e12)
    throw new Error('Digite um valor válido, como 1.234,56.')
  return v
}
export function dataOk(d) {
  if (!/^20\d\d-\d\d-\d\d$/.test(d || '') || dataNoMes(mesDe(d), Number(d.slice(8))) !== d || Number(d.slice(5, 7)) > 12)
    throw new Error('Confira a data.')
  return d
}
export function inteiro(t, min, max, nome) {
  const n = Number(t)
  if (!Number.isInteger(n) || n < min || n > max)
    throw new Error(`${nome}: use um número de ${min} a ${max}.`)
  return n
}
export function obrig(t, msg) {
  const s = String(t ?? '').trim()
  if (!s)
    throw new Error(msg)
  return s.slice(0, 120)
}
/** Valida e monta o documento de um lançamento. Usado pelo formulário e pelo assistente. */
export function documento(M, v, antigo) {
  const valor = Number.isInteger(v.centavos)
    ? v.centavos
    : centavos(v.valor)
  const data = dataOk(v.data)
  if (v.tipo === 'transf') {
    if (!M.conta(v.de) || !M.conta(v.para) || v.de === v.para)
      throw new Error('Escolha duas contas diferentes.')
    return {
      k: 'transf',
      id: antigo?.id || crypto.randomUUID(),
      de: v.de,
      para: v.para,
      valor,
      data,
    }
  }
  const { onde, ...c } = comuns(M, v)
  if (v.repetir && v.repetir !== 'nao') {
    const s = {
      k: 'serie',
      id: crypto.randomUUID(),
      tipo: v.tipo,
      exc: v.situacao && v.situacao !== 'pendente' && !c.cartao
        ? {
            [mesDe(data)]: {
              baixa: baixaDe(M, v, data, c.conta),
            },
          }
        : {},
      vers: [
        {
          ...c,
          valor,
          de: mesDe(data),
          dia: diaDe(data),
          freq: v.repetir,
          mesAnual: data.slice(5, 7),
        },
      ],
    }
    if (v.quitar)
      quitarPassado(M, s, v)
    return s
  }
  const d = {
    k: 'mov',
    id: antigo?.id || crypto.randomUUID(),
    tipo: v.tipo,
    ...c,
    valor,
    data,
    parcelas: 1,
    baixa: null,
  }
  if (c.cartao) {
    if (v.tipo === 'despesa')
      d.parcelas = inteiro(v.parcelas || 1, 1, 48, 'Parcelas')
    if (v.quitar && v.tipo === 'despesa') {
      const car = M.cartao(c.cartao)
      let q = null
      const ini = M.mesFatura(car, data)
      for (let i = 0; i < d.parcelas; i++) {
        const m = somaMes(ini, i)
        if (M.datasFatura(car, m).vence < M.hoje)
          q = m
      }
      if (q)
        d.quit = antigo?.quit || q
    }
  }
  else if (v.situacao !== 'pendente') {
    const mesmaData = antigo?.baixa && antigo.baixa.data !== antigo.data
    d.baixa = baixaDe(M, v, mesmaData ? antigo.baixa.data : data, c.conta)
  }
  return d
}
/** Recorrência que começou antes de hoje: os meses que já venceram entram pagos. */
function quitarPassado(M, s, v) {
  const [ver] = s.vers
  if (ver.cartao) {
    const car = M.cartao(ver.cartao)
    const venceu = m => M.datasFatura(car, m).vence < M.hoje
    if (s.tipo === 'despesa') {
      ver.quit = [
        M.mesAtual,
        somaMes(M.mesAtual, -1),
      ].find(venceu)
    }
    return
  }
  if (v.situacao === 'pendente')
    return
  for (let m = somaMes(ver.de, 1); m <= M.mesAtual; m = somaMes(m, 1)) {
    const o = M.ocorrencia(s, m)
    if (o && o.data < M.hoje) {
      // Antes de a conta existir no painel, o saldo informado já contava com isso.
      const historica = v.situacao === 'historica' || o.data < (M.conta(ver.conta).desde || '')
      s.exc[m] = {
        baixa: { data: o.data, conta: ver.conta, historica },
      }
    }
  }
}
function baixaDe(M, v, data, conta) {
  if (data > M.hoje)
    throw new Error('Data futura ainda não pode estar paga. Marque como pendente.')
  return { data, conta, historica: v.situacao === 'historica' }
}
export function comuns(M, v) {
  const [tipo, id] = String(v.onde || '').split(':')
  if (!(tipo === 'conta'
    ? M.conta(id)
    : tipo === 'cartao' && M.cartao(id))) {
    throw new Error('Escolha uma conta ou um cartão.')
  }
  const cat = v.cat === '+'
    ? obrig(v.novaCat, 'Dê um nome à nova categoria.')
    : obrig(v.cat, 'Escolha uma categoria.')
  const sub = (v.sub || '').trim().slice(0, 40)
  const pix = tipo === 'conta' && !!v.pix
  return {
    desc: (v.desc || '').trim().slice(0, 80) || sub || cat,
    cat,
    sub,
    conta: tipo === 'conta'
      ? id
      : null,
    cartao: tipo === 'cartao'
      ? id
      : null,
    pix,
    dest: pix
      ? (v.dest || '').trim().slice(0, 60)
      : '',
  }
}
/** Aplica o "Pagar como?" e devolve o documento a gravar. */
export function baixado(M, ref, doc, v) {
  const data = dataOk(v.data)
  if (data > M.hoje)
    throw new Error('A data da baixa não pode ser futura.')
  const historica = v.meio === 'historica'
  const pix = v.meio === 'pix'
  const conta = v.conta || M.contaPrincipal?.id
  const b = { data, conta, historica }
  const troca = pix
    ? {
        pix,
        dest: (v.dest || '').trim(),
      }
    : { pix: false, dest: '' }
  let novo
  if (ref.k === 'fatura') {
    const valor = centavos(v.valor)
    novo = {
      k: 'pagfat',
      id: crypto.randomUUID(),
      cartao: ref.id,
      mes: ref.mes,
      valor,
      data,
      conta,
      historica,
      pix,
    }
  }
  else if (ref.k === 'emprestimo') {
    novo = {
      ...doc,
      pagas: {
        ...doc.pagas,
        [ref.i]: { ...b, valor: doc.parcela },
      },
    }
  }
  else if (v.meio === 'cartao') {
    const c = {
      cartao: v.cartao,
      conta: null,
      data,
      baixa: null,
      pix: false,
      dest: '',
    }
    novo = ref.k === 'mov'
      ? {
          ...doc,
          ...c,
        }
      : {
          ...doc,
          exc: {
            ...doc.exc,
            [ref.mes]: {
              ...doc.exc?.[ref.mes],
              ...c,
              pagoCartao: true,
            },
          },
        }
  }
  else {
    // Baixa histórica preserva a marcação de Pix que o lançamento já tinha.
    const c = {
      ...(historica
        ? {}
        : { ...troca, conta }),
      baixa: b,
    }
    novo = ref.k === 'mov'
      ? {
          ...doc,
          ...c,
        }
      : {
          ...doc,
          exc: {
            ...doc.exc,
            [ref.mes]: {
              ...doc.exc?.[ref.mes],
              ...c,
            },
          },
        }
  }
  return novo
}
export function semBaixa(ref, doc) {
  const d = structuredClone(doc)
  if (ref.k === 'emprestimo')
    delete d.pagas[ref.i]
  else if (ref.k === 'serie')
    d.exc[ref.mes].baixa = null
  else d.baixa = null
  return d
}

// ---------- cópia de segurança ----------
const int = Number.isSafeInteger
const mesOk = m => /^20\d\d-(?:0[1-9]|1[0-2])$/.test(m)
const diaOk = n => int(n) && n >= 1 && n <= 31
function dOk(d) {
  try {
    return dataOk(d) === d
  }
  catch { return false }
}
const TIPO = ['despesa', 'receita']
const FORMATO = {
  conta: d => int(d.inicial),
  cartao: d => int(d.limite) && d.ciclos.length > 0 && d.ciclos.every(c => dOk(c.de) && diaOk(c.fecha) && diaOk(c.vence)),
  mov: d => TIPO.includes(d.tipo) && int(d.valor) && dOk(d.data) && (d.parcelas == null || (int(d.parcelas) && d.parcelas >= 1 && d.parcelas <= 48)),
  serie: d => TIPO.includes(d.tipo) && d.vers.length > 0
    && d.vers.every(v => mesOk(v.de) && int(v.valor) && diaOk(v.dia) && ['mensal', 'anual'].includes(v.freq))
    && Object.entries(d.exc || {}).every(([m, e]) => mesOk(m) && (e.valor == null || int(e.valor)) && (e.data == null || dOk(e.data))),
  emprestimo: d => int(d.valor) && int(d.parcela) && int(d.n) && d.n >= 1 && d.n <= 480 && dOk(d.primeira) && (!d.credito || dOk(d.credito))
    && Object.entries(d.pagas || {}).every(([i, b]) => i < d.n && dOk(b.data) && (b.valor == null || int(b.valor))),
  pagfat: d => int(d.valor) && dOk(d.data) && mesOk(d.mes),
  transf: d => int(d.valor) && dOk(d.data),
  meta: d => int(d.alvo) && int(d.guardado) && (d.aporte == null
    ? mesOk(d.prazo)
    : int(d.aporte) && (d.aporte > 0 || (d.aporte === 0 && d.guardado >= d.alvo))),
  teto: d => int(d.valor) && d.valor > 0 && typeof d.cat === 'string' && !!d.cat.trim(),
  config: d => d.foto == null || /^data:image\/jpeg;base64,[\w+/=]+$/.test(d.foto),
}
/** Lê a cópia e só devolve os itens se o painel conseguir fazer as contas com eles. */
export function lerCopia(texto, hoje) {
  try {
    const { itens } = JSON.parse(texto)
    const ok = d => Object.hasOwn(FORMATO, d.k) && /^[\w-]{1,80}$/.test(d.id) && FORMATO[d.k](d)
      && [
        d,
        ...Object.values(d.exc || {}),
      ].every(x => !x.baixa || dOk(x.baixa.data))
    if (itens.every(ok)) {
      const m = criarMotor(itens, hoje)
      m.cartoes.forEach(c => m.limiteUsado(c.id))
      if (int(m.previsao(m.mesAtual)))
        return itens
    }
  }
  catch {}
  throw new Error('Este arquivo não é uma cópia do painel ou está danificado. Nada foi alterado.')
}
