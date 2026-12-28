// Rodar: pnpm vitest run --project financas
import assert from 'node:assert/strict'
import { it, vi } from 'vitest'
import { exemplo } from './exemplo.js'
import { apagarSerie, baixado, centavos, criarMotor, dividir, documento, editarSerie, lerCopia, semBaixa, somaMes } from './motor.js'

const HOJE = '2026-06-15'
const A = {
  k: 'conta',
  id: 'a',
  nome: 'A',
  inicial: 100000,
}
const B = {
  k: 'conta',
  id: 'b',
  nome: 'B',
  inicial: 0,
}
const C = {
  k: 'cartao',
  id: 'c',
  nome: 'C',
  limite: 500000,
  conta: 'a',
  ciclos: [
    {
      de: '2000-01-01',
      fecha: 25,
      vence: 5,
      noDia: true,
    },
  ],
}
function mov(id, x) {
  return {
    k: 'mov',
    id,
    tipo: 'despesa',
    desc: id,
    cat: 'X',
    ...x,
  }
}
const paga = (data, conta = 'a', historica = false) => ({ data, conta, historica })
const motor = (...d) => criarMotor([A, B, C, ...d], HOJE)
function serie(x = {}, s = {}) {
  return {
    k: 'serie',
    id: 's',
    tipo: 'despesa',
    vers: [
      {
        de: '2026-04',
        desc: 'Net',
        valor: 10000,
        dia: 31,
        freq: 'mensal',
        conta: 'a',
        ...x,
      },
    ],
    exc: {},
    ...s,
  }
}

it('parcelas somam o valor exato', () => {
  assert.deepEqual(dividir(1000, 3), [334, 333, 333])
  assert.equal(somaMes('2026-01', -1), '2025-12')
})

it('1 e 3: compra no cartão não mexe na conta; pagar fatura não conta de novo', () => {
  const compra = mov('x', { valor: 30000, data: '2026-05-10', cartao: 'c' })
  let m = motor(compra)
  assert.equal(m.saldoTotal(), 100000)
  assert.equal(m.totais('2026-06').despesa, 30000)
  m = motor(compra, {
    k: 'pagfat',
    id: 'p',
    cartao: 'c',
    mes: '2026-06',
    valor: 30000,
    data: '2026-06-05',
    conta: 'a',
  })
  assert.equal(m.totais('2026-06').despesa, 30000)
  assert.equal(m.saldoTotal(), 70000)
  assert.equal(m.fatura('c', '2026-06').status, 'paga')
})

it('2: transferência não é receita nem despesa', () => {
  const m = motor({
    k: 'transf',
    id: 't',
    de: 'a',
    para: 'b',
    valor: 40000,
    data: '2026-06-01',
  })
  assert.equal(m.saldoConta('a'), 60000)
  assert.equal(m.saldoConta('b'), 40000)
  assert.equal(m.totais('2026-06').despesa + m.totais('2026-06').receita, 0)
})

it('4: total, pago e falta separados; previsão desconta só a falta', () => {
  const m = motor(mov('x', { valor: 50000, data: '2026-06-01', cartao: 'c' }), {
    k: 'pagfat',
    id: 'p',
    cartao: 'c',
    mes: '2026-07',
    valor: 20000,
    data: '2026-06-10',
    conta: 'a',
  })
  const f = m.fatura('c', '2026-07')
  assert.deepEqual([f.total, f.pago, f.falta], [50000, 20000, 30000])
  assert.equal(m.previsao('2026-06'), 80000)
  assert.equal(m.previsao('2026-07'), 50000)
})

it('4: crédito de fatura paga a mais passa para a seguinte', () => {
  const m = motor(mov('x', { valor: 10000, data: '2026-05-01', cartao: 'c' }), mov('y', { valor: 10000, data: '2026-06-01', cartao: 'c' }), {
    k: 'pagfat',
    id: 'p',
    cartao: 'c',
    mes: '2026-06',
    valor: 13000,
    data: '2026-06-05',
    conta: 'a',
  })
  assert.equal(m.fatura('c', '2026-07').falta, 7000)
})

it('5: fechamento decide a fatura e o parcelado segue nos meses seguintes', () => {
  const m = motor(mov('x', {
    valor: 30001,
    data: '2026-06-25',
    cartao: 'c',
    parcelas: 3,
  }))
  assert.equal(m.mesFatura(C, '2026-06-24'), '2026-07')
  assert.equal(m.mesFatura(C, '2026-06-25'), '2026-08')
  assert.deepEqual([
    '2026-07',
    '2026-08',
    '2026-09',
    '2026-10',
    '2026-11',
  ].map(x => m.fatura('c', x).total), [0, 10001, 10000, 10000, 0])
  const mesmo = {
    ...C,
    ciclos: [
      {
        de: '2000-01-01',
        fecha: 5,
        vence: 15,
        noDia: false,
      },
    ],
  }
  assert.equal(m.mesFatura(mesmo, '2026-06-05'), '2026-06')
  assert.equal(m.mesFatura(mesmo, '2026-06-06'), '2026-07')
})

it('5: mudar o fechamento não troca compra antiga de fatura', () => {
  const novo = {
    ...C,
    ciclos: [
      ...C.ciclos,
      {
        de: '2026-06-15',
        fecha: 1,
        vence: 10,
        noDia: true,
      },
    ],
  }
  const m = criarMotor([A, novo], HOJE)
  assert.equal(m.mesFatura(novo, '2026-05-10'), '2026-06')
})

it('5: limite conta todas as parcelas; quitadas de antes liberam sem mexer no saldo', () => {
  const m = motor(mov('x', {
    valor: 40000,
    data: '2026-04-10',
    cartao: 'c',
    parcelas: 4,
    quit: '2026-06',
  }))
  assert.equal(m.limiteUsado('c'), 20000)
  assert.equal(m.fatura('c', '2026-06').falta, 0)
  assert.equal(m.saldoTotal(), 100000)
})

it('6: baixa histórica quita sem mexer no saldo', () => {
  const m = motor(mov('x', {
    valor: 5000,
    data: '2026-06-01',
    baixa: paga('2026-06-01', 'a', true),
  }), mov('y', {
    valor: 7000,
    data: '2026-06-01',
    baixa: paga('2026-06-02'),
  }))
  assert.equal(m.saldoTotal(), 93000)
  assert.equal(m.totais('2026-06').despesa, 12000)
  assert.equal(m.pendentes('2026-06').length, 0)
})

it('previsão inclui atrasados e o que falta receber', () => {
  const m = motor(mov('x', { valor: 5000, data: '2026-05-01' }), mov('y', { tipo: 'receita', valor: 9000, data: '2026-06-20' }))
  assert.equal(m.previsao('2026-06'), 104000)
  assert.equal(m.saldoTotal(), 100000)
})

it('7: "só esta" muda um mês; "próximas" não toca no que passou', () => {
  const s = serie()
  const novo = { ...s.vers[0], valor: 12000 }
  const so = motor(editarSerie(s, '2026-07', novo, 'so', HOJE))
  assert.deepEqual(['2026-06', '2026-07', '2026-08'].map(x => so.totais(x).despesa), [10000, 12000, 10000])
  const px = motor(editarSerie(s, '2026-07', novo, 'proximas', HOJE))
  assert.deepEqual([
    '2026-05',
    '2026-06',
    '2026-07',
    '2026-08',
  ].map(x => px.totais(x).despesa), [10000, 10000, 12000, 12000])
  assert.throws(() => editarSerie(s, '2026-05', novo, 'proximas', HOJE), /fechou/)
  assert.throws(() => apagarSerie(s, '2026-05', 'so', HOJE), /fechou/)
  assert.equal(px.ocorrencia(s, '2026-06').data, '2026-06-30')
})

it('7: ocorrência futura já paga guarda o valor antigo', () => {
  const s = serie({}, {
    exc: {
      '2026-08': {
        baixa: paga('2026-06-10'),
      },
    },
  })
  const m = motor(editarSerie(s, '2026-07', { ...s.vers[0], valor: 12000 }, 'proximas', HOJE))
  assert.equal(m.totais('2026-08').despesa, 10000)
  assert.equal(m.totais('2026-09').despesa, 12000)
  assert.equal(m.saldoTotal(), 90000)
})

it('7: apagar as próximas encerra a série e mantém o passado', () => {
  const m = motor(apagarSerie(serie(), '2026-07', 'proximas', HOJE))
  assert.equal(m.totais('2026-06').despesa, 10000)
  assert.equal(m.totais('2026-07').despesa, 0)
  assert.equal(apagarSerie(serie({ de: '2026-07' }), '2026-07', 'proximas', HOJE), null)
})

it('empréstimo: crédito é receita, parcela paga sai da conta', () => {
  const m = motor({
    k: 'emprestimo',
    id: 'e',
    nome: 'E',
    conta: 'a',
    valor: 50000,
    credito: '2026-05-10',
    parcela: 6000,
    n: 10,
    primeira: '2026-06-10',
    pagas: {
      0: paga('2026-06-10'),
    },
  })
  assert.equal(m.saldoTotal(), 144000)
  assert.equal(m.totais('2026-05').receita, 50000)
  assert.equal(m.totais('2026-07').despesa, 6000)
  assert.equal(m.totais('2027-04').despesa, 0)
})

const salario = {
  k: 'serie',
  id: 'r',
  tipo: 'receita',
  vers: [
    {
      de: '2026-06',
      desc: 'Salário',
      valor: 300000,
      dia: 20,
      freq: 'mensal',
      conta: 'a',
    },
  ],
  exc: {},
}
const meta = {
  k: 'meta',
  id: 'm',
  nome: 'Viagem',
  alvo: 1200000,
  guardado: 0,
  prazo: '2026-12',
}
it('simulador: aceitável, arriscado e inviável', () => {
  assert.equal(motor().simular({ valor: 100, data: HOJE }).veredito, 'sem-renda')
  const m = motor(salario)
  assert.equal(m.simular({ valor: 50000, data: HOJE, conta: 'a' }).veredito, 'aceitavel')
  assert.equal(m.simular({ valor: 500000, data: HOJE, conta: 'a' }).veredito, 'inviavel')
  assert.equal(m.simular({
    valor: 600000,
    data: HOJE,
    cartao: 'c',
    parcelas: 12,
  }).motivos[0].tipo, 'limite')
  assert.equal(m.simular({
    valor: 250000,
    data: HOJE,
    cartao: 'c',
    parcelas: 1,
  }).veredito, 'arriscado')
})
it('simulador: diz quanto tira das metas', () => {
  // meta pede 2.000/mês; sobra 1.000 de folga da renda de 3.000
  const semCaixa = criarMotor([
    { ...A, inicial: -300000 },
    C,
    salario,
    meta,
  ], HOJE)
  const r = semCaixa.simular({
    valor: 300000,
    data: HOJE,
    cartao: 'c',
    parcelas: 2,
  })
  assert.equal(r.veredito, 'arriscado')
  assert.deepEqual(r.impacto[0], {
    id: 'm',
    nome: 'Viagem',
    parte: 100000,
    pct: 8,
    atraso: 1,
  })
})

it('6: conta fixa paga adiantada no cartão entra na fatura da data do pagamento', () => {
  const s = serie({}, {
    exc: {
      '2026-09': {
        cartao: 'c',
        conta: null,
        data: '2026-06-10',
        pagoCartao: true,
      },
    },
  })
  const m = motor(s)
  assert.equal(m.fatura('c', '2026-07').total, 10000)
  assert.equal(m.limiteUsado('c'), 10000)
  assert.equal(m.totais('2026-09').despesa, 0)
})
it('empréstimo: antecipar parcela distante sai do saldo', () => {
  const m = motor({
    k: 'emprestimo',
    id: 'e',
    nome: 'E',
    conta: 'a',
    valor: 1,
    parcela: 6000,
    n: 60,
    primeira: '2026-06-10',
    pagas: {
      59: paga('2026-06-10'),
    },
  })
  assert.equal(m.saldoTotal(), 94000)
})

// ---------- encerrar, empréstimo editado ----------
it('7: encerrar a recorrência mantém o mês futuro já pago', () => {
  const s = serie({}, {
    exc: {
      '2026-08': {
        baixa: paga('2026-06-10'),
      },
      '2026-09': { valor: 5 },
    },
  })
  for (const mes of ['2026-07', '2026-06']) {
    const fim = apagarSerie(s, mes, 'proximas', HOJE)
    const m = motor(fim)
    assert.equal(m.saldoTotal(), 90000)
    assert.deepEqual(['2026-07', '2026-08', '2026-09'].map(x => m.totais(x).despesa), [0, 10000, 0])
    // encerrar de novo, a partir do mês pago, não reabre os meses do meio
    assert.equal(motor(apagarSerie(fim, '2026-08', 'proximas', HOJE)).totais('2026-07').despesa, 0)
  }
  const nova = serie({ de: '2026-07' }, {
    exc: {
      '2026-08': {
        baixa: paga('2026-06-10'),
      },
    },
  })
  assert.equal(motor(apagarSerie(nova, '2026-07', 'proximas', HOJE)).saldoTotal(), 90000)
})
const emprestimo = {
  k: 'emprestimo',
  id: 'e',
  nome: 'E',
  conta: 'a',
  valor: 100000,
  parcela: 30000,
  n: 10,
  primeira: '2026-05-10',
  pagas: {},
}
it('empréstimo: mudar a parcela não altera o que já foi pago', () => {
  const ref = { k: 'emprestimo', id: 'e', i: 0 }
  const pago = baixado(motor(emprestimo), ref, emprestimo, { meio: 'conta', conta: 'a', data: '2026-05-10' })
  const m = motor({ ...pago, parcela: 32000 })
  assert.equal(m.saldoTotal(), 70000)
  assert.deepEqual(['2026-05', '2026-06'].map(x => m.totais(x).despesa), [30000, 32000])
  assert.equal(motor(semBaixa(ref, pago)).saldoTotal(), 100000)
})

// ---------- montagem dos documentos ----------
function form(x) {
  return {
    tipo: 'despesa',
    valor: '100,00',
    data: '2026-06-10',
    onde: 'conta:a',
    cat: 'Casa',
    situacao: 'paga',
    ...x,
  }
}
const montar = (x, ...d) => documento(motor(...d), form(x))

it('valor digitado vira centavos', () => {
  assert.deepEqual(['1.234,56', '1234.5', 'R$ 10', '1.000'].map(x => centavos(x)), [123456, 123450, 1000, 100000])
  for (const x of ['', '0', '-5', 'abc', '1,2,3']) assert.throws(() => centavos(x), /válido/)
})
it('lançamento: pago mexe no saldo, histórico e pendente não', () => {
  const saldo = situacao => motor(montar({ situacao })).saldoTotal()
  assert.deepEqual(['paga', 'historica', 'pendente'].map(saldo), [90000, 100000, 100000])
  assert.throws(() => montar({ data: '2026-06-20' }), /futura/)
  assert.throws(() => montar({ data: '2026-02-30' }), /data/)
  assert.throws(() => montar({ onde: 'conta:z' }), /conta/)
  assert.throws(() => montar({ tipo: 'transf', de: 'a', para: 'a' }), /diferentes/)
})
it('compra antiga no cartão: quita só as faturas vencidas', () => {
  const d = montar({
    onde: 'cartao:c',
    data: '2026-04-10',
    parcelas: '4',
    quitar: 'on',
  })
  assert.deepEqual([d.quit, d.baixa, d.conta], ['2026-06', null, null])
  assert.equal(motor(d).previsao('2026-07'), 97500)
})
it('recorrência com início antigo não vira atraso', () => {
  const antiga = { data: '2026-01-31', repetir: 'mensal', situacao: 'historica' }
  let m = motor(montar({ ...antiga, quitar: 'on' }))
  assert.deepEqual([
    m.saldoTotal(),
    m.previsao('2026-06'),
  ], [100000, 90000])
  // desmarcado, os meses continuam em aberto
  m = motor(montar(antiga))
  assert.equal(m.previsao('2026-06'), 50000)
  // salário antigo não infla a previsão; o de hoje em diante segue pendente
  m = motor(montar({
    ...antiga,
    tipo: 'receita',
    data: '2026-01-20',
    quitar: 'on',
  }))
  assert.equal(m.previsao('2026-06'), 110000)
  // pago de verdade depois que a conta entrou no painel sai do saldo; antes disso, é histórico
  const conta = { ...A, desde: '2026-04-01' }
  const mm = criarMotor([conta], HOJE)
  const s = documento(mm, form({
    data: '2026-03-10',
    repetir: 'mensal',
    situacao: 'historica',
    quitar: 'on',
  }))
  assert.equal(criarMotor([conta, s], HOJE).saldoTotal(), 100000)
  const p = documento(mm, form({ data: '2026-04-10', repetir: 'mensal', quitar: 'on' }))
  assert.equal(criarMotor([conta, p], HOJE).saldoTotal(), 70000)
  const anual = montar({
    ...antiga,
    data: '2024-03-10',
    repetir: 'anual',
    quitar: 'on',
  })
  assert.deepEqual(Object.keys(anual.exc), ['2024-03', '2025-03', '2026-03'])
})
it('recorrência antiga no cartão: faturas vencidas entram pagas e liberam o limite', () => {
  const m = motor(montar({
    data: '2026-01-10',
    repetir: 'mensal',
    onde: 'cartao:c',
    quitar: 'on',
  }))
  assert.deepEqual(['2026-02', '2026-06', '2026-07'].map(x => m.fatura('c', x).falta), [0, 0, 10000])
  assert.equal(m.limiteUsado('c'), 10000)
  assert.equal(m.previsao('2026-06'), 100000)
})
it('6: "Pagar como?" em lançamento, recorrência e fatura', () => {
  const x = mov('x', { valor: 5000, data: '2026-06-01', conta: 'a' })
  const ref = { k: 'mov', id: 'x' }
  const pagar = v => baixado(motor(x), ref, x, { data: '2026-06-10', conta: 'b', ...v })
  assert.equal(motor(pagar({ meio: 'conta' })).saldoConta('b'), -5000)
  assert.equal(pagar({ meio: 'pix', dest: ' Ana ' }).dest, 'Ana')
  assert.equal(motor(pagar({ meio: 'historica' })).saldoTotal(), 100000)
  const noCartao = motor(pagar({ meio: 'cartao', cartao: 'c' }))
  assert.deepEqual([
    noCartao.saldoTotal(),
    noCartao.fatura('c', '2026-07').total,
  ], [100000, 5000])
  assert.throws(() => pagar({ meio: 'conta', data: '2026-06-16' }), /futura/)

  const s = serie()
  const rs = { k: 'serie', id: 's', mes: '2026-06' }
  const sp = baixado(motor(s), rs, s, { meio: 'conta', conta: 'b', data: '2026-06-10' })
  assert.equal(motor(sp).saldoConta('b'), -10000)
  assert.equal(motor(semBaixa(rs, sp)).saldoTotal(), 100000)

  const f = baixado(motor(x), { k: 'fatura', id: 'c', mes: '2026-07' }, C, {
    meio: 'conta',
    conta: 'a',
    data: '2026-06-10',
    valor: '20',
  })
  assert.deepEqual([f.k, f.cartao, f.mes, f.valor], ['pagfat', 'c', '2026-07', 2000])
})
it('7: trocar a conta de uma ocorrência paga leva a baixa junto; no cartão ela sai', () => {
  const s = serie({}, {
    exc: {
      '2026-06': {
        baixa: paga('2026-06-10'),
      },
    },
  })
  for (const alcance of ['so', 'proximas']) {
    const m = motor(editarSerie(s, '2026-06', { ...s.vers[0], conta: 'b' }, alcance, HOJE))
    assert.deepEqual([
      m.saldoConta('a'),
      m.saldoConta('b'),
    ], [100000, -10000])
    const c = motor(editarSerie(s, '2026-06', { ...s.vers[0], conta: null, cartao: 'c' }, alcance, HOJE))
    assert.equal(c.saldoTotal(), 100000)
  }
})

// ---------- cópia ----------
it('cópia: aceita a do painel e recusa item incompleto', () => {
  const itens = [
    A,
    C,
    serie(),
    emprestimo,
    meta,
    mov('x', { valor: 1, data: HOJE, cartao: 'c' }),
    { k: 'config', id: 'config', principal: 'a' },
  ]
  const ler = i => lerCopia(JSON.stringify({ itens: i }), HOJE)
  assert.deepEqual(ler(itens), itens)
  assert.throws(() => lerCopia('nada', HOJE), /cópia/)
  for (const ruim of [
    null,
    { k: 'constructor', id: 'x' },
    mov('x', { valor: 1 }),
    mov('x', { data: HOJE }),
    mov('x', { valor: 1, data: '9999-12-01' }),
    mov('x', { valor: 1, data: HOJE, baixa: {} }),
    { ...C, id: 'd', ciclos: [] },
    serie({}, { vers: [] }),
    serie({}, {
      exc: { zzzz: {} },
    }),
    {
      ...emprestimo,
      pagas: {
        1e9: paga(HOJE),
      },
    },
    {
      k: 'pagfat',
      id: 'p',
      cartao: 'c',
      mes: '2026-06',
      data: HOJE,
    },
  ]) {
    assert.throws(() => ler([A, ruim]), /cópia/)
  }
})

it('gravar: respeita o ritmo do banco e só apaga depois de gravar tudo', async () => {
  vi.useFakeTimers()
  const banco = new Map([
    [
      'velho',
      { k: 'conta' },
    ],
  ])
  let juntas = 0
  let falhas = 3
  let caiu = false
  const doc = p => ({
    async set(d) {
      if (++juntas > 5 || falhas-- > 0) {
        juntas--
        // eslint-disable-next-line no-throw-literal
        throw { code: 'resource_exhausted' }
      }
      await new Promise(ok => setTimeout(ok, 10))
      juntas--
      if (caiu)
        throw new Error('rede')
      banco.set(p.slice(6), d)
    },
    delete: async () => banco.delete(p.slice(6)),
  })
  const db = {
    doc,
    collection: () => ({
      onSnapshot: f => f({
        docs: [],
        metadata: { fromCache: false },
      }),
    }),
  }
  vi.stubGlobal('window', {
    claude: {
      use: async () => db,
    },
  })
  const { gravar, iniciar } = await import('./dados.js')
  await iniciar(() => {})
  const itens = Array.from({ length: 100 }, (_, i) => ({ k: 'transf', id: `t${i}` }))
  const p = gravar(itens, ['velho'])
  await vi.runAllTimersAsync()
  await p
  assert.deepEqual([
    banco.size,
    banco.has('velho'),
  ], [100, false])

  banco.set('velho', {})
  caiu = true
  const q = assert.rejects(gravar(itens, ['velho']), /Só uma parte/)
  await vi.runAllTimersAsync()
  await q
  assert.ok(banco.has('velho'))
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('exemplo: em qualquer dia há saldo positivo, pendência e fatura vencida paga', () => {
  for (const hoje of [
    '2026-12-28',
    '2026-12-01',
    '2027-02-28',
    '2027-03-31',
    '2027-05-05',
    '2028-02-29',
  ]) {
    const docs = exemplo(hoje)
    const M = criarMotor(docs, hoje)
    assert.equal(new Set(docs.map(d => d.id)).size, docs.length, hoje)
    M.contas.forEach(c => assert.ok(M.saldoConta(c.id) > 0, `${hoje} ${c.nome}`))
    assert.ok(M.pendentes(M.mesAtual).some(p => p.tipo === 'receita'), hoje)
    M.cartoes.forEach((c) => {
      const f = M.fatura(c.id, somaMes(M.mesAtual, -1))
      assert.equal(f.falta, 0, `${hoje} ${c.nome}`)
      assert.ok(M.limiteUsado(c.id) < c.limite, hoje)
    })
  }
})

it('metas: o aporte define o prazo e o recomendado preserva contas, faturas e saldo', () => {
  const serie = (id, tipo, valor, extra = {}) => ({
    k: 'serie',
    id,
    tipo,
    exc: {
      '2026-06': {
        baixa: { data: HOJE, conta: 'a', historica: true },
      },
    },
    vers: [
      {
        de: '2026-06',
        desc: id,
        valor,
        dia: 5,
        freq: 'mensal',
        mesAnual: '01',
        cat: 'X',
        conta: 'a',
        cartao: null,
        ...extra,
      },
    ],
  })
  const meta = {
    k: 'meta',
    id: 'm',
    nome: 'Moto',
    alvo: 500000,
    guardado: 50000,
    aporte: 40000,
  }
  const base = [
    { ...A, inicial: 500000, desde: '2026-01-01' },
    C,
    meta,
  ]
  assert.equal(criarMotor(base, HOJE).aporteSeguro(), null)

  const docs = [
    ...base,
    serie('salario', 'receita', 300000),
    serie('aluguel', 'despesa', 100000),
    serie('plano', 'despesa', 50000, { conta: null, cartao: 'c' }),
  ]
  const M = criarMotor(docs, HOJE)
  assert.equal(M.metas[0].prazo, '2027-06') // faltam 4.500, 12 meses de 400
  assert.equal(M.metaMensal(M.metas[0]), 40000)
  const r = M.aporteSeguro()
  assert.equal(r.renda - r.contas - r.faturas - r.avulsos, r.sobra)
  assert.equal(r.faturas, 50000)
  assert.equal(r.valor, 120000) // 80% de 1.500
  assert.equal(r.aperto, null)

  // sobra existe, mas o saldo começa quase zerado: quem manda é o saldo
  const apertado = criarMotor(docs.map(d => (d.id === 'a'
    ? { ...d, inicial: -100000 }
    : d)), HOJE).aporteSeguro()
  assert.equal(apertado.valor, 0)
  assert.equal(apertado.aperto, '2026-06')
  // contas acima da renda
  assert.equal(criarMotor([
    ...docs,
    serie('extra', 'despesa', 200000),
  ], HOJE).aporteSeguro().valor, 0)

  const ok = itens => lerCopia(JSON.stringify({ itens }), HOJE)
  ok(docs)
  assert.throws(() => ok([
    ...base.slice(0, 2),
    { ...meta, aporte: 0 },
  ]))
  assert.throws(() => ok([
    A,
    { k: 'config', id: 'config', foto: 'https://exemplo.com/x.png' },
  ]))
})

it('limites: o da pessoa vence o sugerido e nunca libera mais que a sobra do mês', () => {
  const gasto = (id, cat, valor) => mov(id, {
    cat,
    valor,
    data: HOJE,
    conta: 'a',
    baixa: { data: HOJE, conta: 'a', historica: false },
  })
  const salario = {
    k: 'serie',
    id: 's',
    tipo: 'receita',
    exc: {},
    vers: [
      {
        de: '2026-06',
        desc: 's',
        valor: 300000,
        dia: 20,
        freq: 'mensal',
        mesAnual: '01',
        cat: 'Salário',
        conta: 'a',
        cartao: null,
      },
    ],
  }
  const docs = [
    A,
    gasto('x', 'Fast food', 16000),
    gasto('y', 'Compras', 10000),
    gasto('z', 'Transporte', 25000),
    gasto('w', 'Presentes', 5000),
    {
      k: 'teto',
      id: 't',
      cat: 'fast food',
      valor: 15000,
    },
    {
      k: 'teto',
      id: 't2',
      cat: 'Pets',
      valor: 20000,
    },
  ]
  const ver = (extra) => {
    const o = criarMotor([
      ...docs,
      ...extra,
    ], HOJE).orcamento('2026-06')
    return {
      ...o,
      por: Object.fromEntries(o.itens.map(i => [i.cat, i])),
    }
  }
  const o = ver([salario])
  assert.equal(o.livre, 300000 - 56000)
  assert.deepEqual([o.por['Fast food'].nivel, o.por['Fast food'].resta, o.por['Fast food'].id], ['ruim', -1000, 't'])
  assert.deepEqual([o.por.Compras.nivel, o.por.Compras.teto, o.por.Compras.pode], ['bom', 24000, 14000])
  assert.equal(o.por.Transporte.nivel, 'atencao')
  assert.equal(o.por.Presentes.nivel, null)
  assert.deepEqual([o.por.Pets.gasto, o.por.Pets.pode], [0, 20000])
  // sobra do mês menor que o limite: vale a sobra
  assert.equal(ver([
    salario,
    gasto('v', 'Moradia', 240000),
  ]).por.Compras.pode, 4000)
  assert.equal(ver([
    salario,
    gasto('v', 'Moradia', 290000),
  ]).livre, 0)
  // sem renda, só valem os limites da pessoa
  const s = ver([])
  assert.deepEqual([s.livre, s.por.Compras.nivel, s.por.Pets.pode], [null, null, 20000])
  assert.throws(() => lerCopia(JSON.stringify({
    itens: [
      A,
      {
        k: 'teto',
        id: 't',
        cat: 'X',
        valor: 0,
      },
    ],
  }), HOJE))
})
