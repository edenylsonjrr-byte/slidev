// Rodar: node --test financas/motor.test.js
import assert from 'node:assert/strict'
// eslint-disable-next-line test/no-import-node-test
import { it } from 'node:test'
import { apagarSerie, criarMotor, dividir, editarSerie, somaMes } from './motor.js'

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
